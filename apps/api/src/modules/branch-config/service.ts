import bcrypt from "bcryptjs";
import type {
  AdminBranch,
  AdminBranchUpdate,
  AdminProduct,
  AdminProductsResponse,
  AdminProductState,
  UpdateBranchAdmin,
  AdminProductUpdate,
  BranchAdminAccount,
  CatalogImageUploadResponse,
  CatalogProduct,
  ProductGroup,
  ProductGroupsResponse,
  CatalogResponse,
  ProductSpec,
  NewBranchAdmin,
  Role,
  SuperBranch,
  UpdateCatalogProduct,
} from "@2m/shared";
import { audit } from "../../shared/audit";
import { pool, withTransaction, type Tx } from "../../shared/db";
import { AppError } from "../../shared/errors";
import { catalogImageKey, catalogImageUrl, objectExists, presignPut } from "../../shared/storage";
import * as counters from "../inventory/counters";
import * as repo from "./repo";

export interface Actor {
  id: string;
  role: Role;
}

const productNotFound = () => new AppError(404, "PRODUCT_NOT_FOUND", "Product not found in this branch");
const branchNotFound = () => new AppError(404, "BRANCH_NOT_FOUND", "Branch not found");

export async function listProducts(
  branchId: string,
  opts: { q?: string; category?: string; state?: AdminProductState; page: number },
): Promise<AdminProductsResponse> {
  const [{ rows, hasMore }, overview] = await Promise.all([
    repo.listBranchProducts(pool, branchId, opts),
    repo.branchProductOverview(pool, branchId),
  ]);
  return { products: rows, ...overview, page: opts.page, page_size: repo.ADMIN_PAGE_SIZE, has_more: hasMore };
}

export async function updateProduct(
  actor: Actor,
  branchId: string,
  productId: string,
  body: AdminProductUpdate,
): Promise<AdminProduct> {
  return withTransaction(async (tx) => {
    if (!(await repo.lockBranchProduct(tx, branchId, productId))) throw productNotFound();
    const before = (await repo.getBranchProduct(tx, branchId, productId))!;

    const price = body.price ?? before.price;
    if (typeof body.compare_at_price === "number" && body.compare_at_price <= price) {
      throw new AppError(422, "COMPARE_PRICE_TOO_LOW", "The price before the discount must be above the price");
    }
    // Raising the price to the old one or past it ends the discount.
    const ended = body.compare_at_price === undefined && before.compare_at_price !== null && before.compare_at_price <= price;
    await repo.updateBranchProduct(tx, branchId, productId, ended ? { ...body, compare_at_price: null } : body);
    // Last, because it takes the exclusive stock lock: hold it for as short a time as possible.
    if (body.sellable_qty !== undefined) await counters.setSellable(tx, branchId, productId, body.sellable_qty);

    const after = (await repo.getBranchProduct(tx, branchId, productId))!;
    await audit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      branchId,
      action: "PRODUCT_UPDATED",
      entityType: "product",
      entityId: productId,
      before,
      after,
    });
    return after;
  });
}

// Starts selling a catalogue product in this branch, with its price and stock.
export async function addProductToBranch(
  actor: Actor,
  branchId: string,
  body: { product_id: string; price: number; sellable_qty: number; is_active: boolean },
): Promise<AdminProduct> {
  return withTransaction(async (tx) => {
    if (!(await repo.getBranch(tx, branchId, { lock: true }))) throw branchNotFound();
    if (!(await repo.getCatalogProduct(tx, body.product_id))) {
      throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not found in the catalogue");
    }
    const added = await repo.insertBranchProduct(tx, {
      branchId,
      productId: body.product_id,
      price: body.price,
      isActive: body.is_active,
    });
    if (!added) throw new AppError(409, "PRODUCT_ALREADY_IN_BRANCH", "This branch already sells this product");
    await counters.setSellable(tx, branchId, body.product_id, body.sellable_qty);

    const after = (await repo.getBranchProduct(tx, branchId, body.product_id))!;
    await audit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      branchId,
      action: "PRODUCT_ADDED_TO_BRANCH",
      entityType: "product",
      entityId: body.product_id,
      after,
    });
    return after;
  });
}

export async function listCatalog(opts: {
  q?: string;
  branchId?: string;
  availability?: "sold" | "not_sold";
  page: number;
}): Promise<CatalogResponse> {
  const [{ rows, hasMore }, categories] = await Promise.all([repo.listCatalog(pool, opts), repo.listAllCategories(pool)]);
  return { products: rows, categories, page: opts.page, page_size: repo.ADMIN_PAGE_SIZE, has_more: hasMore };
}

// The browser PUTs the photo straight to storage; the key is saved on the product afterwards.
export async function catalogImageUpload(): Promise<CatalogImageUploadResponse> {
  const key = catalogImageKey();
  return { upload_url: await presignPut(key), key, url: catalogImageUrl(key) };
}

// A key the product does not already have must point at an uploaded object, or the page would show a broken image.
async function assertUploaded(keys: readonly string[], existing: readonly string[] = []): Promise<void> {
  const fresh = keys.filter((k) => !existing.includes(k));
  const found = await Promise.all(fresh.map(objectExists));
  if (found.some((ok) => !ok)) throw new AppError(422, "IMAGE_NOT_UPLOADED", "An image has not finished uploading");
}

// The unique violations a catalogue write can hit.
function uniqueError(err: unknown): unknown {
  const { code, constraint } = err as { code?: string; constraint?: string };
  if (code !== "23505") return err;
  if (constraint === "products_group_label_uq") {
    return new AppError(409, "VARIANT_LABEL_TAKEN", "Another product in this group already has this label");
  }
  if (constraint === "product_groups_name_key") return new AppError(409, "GROUP_NAME_TAKEN", "This group already exists");
  return new AppError(409, "SKU_EXISTS", "This SKU already exists");
}

const groupNotFound = () => new AppError(404, "GROUP_NOT_FOUND", "Product group not found");

// A group and its label go together, and the members of a group share one category.
async function assertVariant(
  tx: Tx,
  v: { group_id: string | null; variant_label: string | null; category: string },
  productId: string | null,
): Promise<void> {
  if ((v.group_id === null) !== (v.variant_label === null)) {
    throw new AppError(422, "VARIANT_LABEL_REQUIRED", "A grouped product needs a variant label, and only then");
  }
  if (v.group_id === null) return;
  if (!(await repo.lockProductGroup(tx, v.group_id))) throw groupNotFound();
  if (await repo.groupHasOtherCategory(tx, v.group_id, v.category, productId)) {
    throw new AppError(409, "VARIANT_CATEGORY_MISMATCH", "The group's products are in another category");
  }
}

export async function listProductGroups(): Promise<ProductGroupsResponse> {
  return { groups: await repo.listProductGroups(pool) };
}

const auditGroup = (tx: Tx, actor: Actor, action: string, id: string, before?: ProductGroup, after?: ProductGroup) =>
  audit(tx, {
    actorId: actor.id,
    actorRole: actor.role,
    branchId: null,
    action,
    entityType: "product_group",
    entityId: id,
    before,
    after,
  });

export async function createProductGroup(actor: Actor, name: string): Promise<ProductGroup> {
  return withTransaction(async (tx) => {
    const id = await repo.insertProductGroup(tx, name).catch((err: unknown) => {
      throw uniqueError(err);
    });
    const after = (await repo.getProductGroup(tx, id))!;
    await auditGroup(tx, actor, "PRODUCT_GROUP_CREATED", id, undefined, after);
    return after;
  });
}

export async function renameProductGroup(actor: Actor, groupId: string, name: string): Promise<ProductGroup> {
  return withTransaction(async (tx) => {
    if (!(await repo.lockProductGroup(tx, groupId))) throw groupNotFound();
    const before = (await repo.getProductGroup(tx, groupId))!;
    await repo.renameProductGroup(tx, groupId, name).catch((err: unknown) => {
      throw uniqueError(err);
    });
    const after = (await repo.getProductGroup(tx, groupId))!;
    await auditGroup(tx, actor, "PRODUCT_GROUP_UPDATED", groupId, before, after);
    return after;
  });
}

export async function deleteProductGroup(actor: Actor, groupId: string): Promise<void> {
  await withTransaction(async (tx) => {
    if (!(await repo.lockProductGroup(tx, groupId))) throw groupNotFound();
    const before = (await repo.getProductGroup(tx, groupId))!;
    if (before.product_count > 0) throw new AppError(409, "GROUP_NOT_EMPTY", "Move its products out first");
    await repo.deleteProductGroup(tx, groupId);
    await auditGroup(tx, actor, "PRODUCT_GROUP_DELETED", groupId, before);
  });
}

export async function createCatalogProduct(
  actor: Actor,
  body: {
    sku: string;
    name: string;
    unit: string;
    category: string;
    weight_kg: number;
    description: string;
    specs: ProductSpec[];
    images: string[];
    group_id: string | null;
    variant_label: string | null;
    variant_sort: number;
    is_ecer: boolean;
  },
): Promise<CatalogProduct> {
  await assertUploaded(body.images);
  return withTransaction(async (tx) => {
    await assertVariant(tx, body, null);
    const id = await repo.insertCatalogProduct(tx, body).catch((err: unknown) => {
      throw uniqueError(err);
    });
    const after = (await repo.getCatalogProduct(tx, id))!;
    await audit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      branchId: null,
      action: "CATALOG_PRODUCT_CREATED",
      entityType: "product",
      entityId: id,
      after,
    });
    return after;
  });
}

// Applies to every branch that sells the product.
export async function updateCatalogProduct(actor: Actor, productId: string, body: UpdateCatalogProduct): Promise<CatalogProduct> {
  return withTransaction(async (tx) => {
    const before = await repo.getCatalogProduct(tx, productId);
    if (!before) throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not found in the catalogue");
    if (body.images) await assertUploaded(body.images, before.images.map((i) => i.key));
    // Leaving a group drops the label with it.
    const patch = body.group_id === null ? { ...body, variant_label: null } : body;
    if (patch.group_id !== undefined || patch.variant_label !== undefined || patch.category !== undefined) {
      await assertVariant(
        tx,
        {
          group_id: patch.group_id === undefined ? before.group_id : patch.group_id,
          variant_label: patch.variant_label === undefined ? before.variant_label : patch.variant_label,
          category: patch.category ?? before.category,
        },
        productId,
      );
    }
    await repo.updateCatalogProduct(tx, productId, patch).catch((err: unknown) => {
      throw uniqueError(err);
    });
    const after = (await repo.getCatalogProduct(tx, productId))!;
    await audit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      branchId: null,
      action: "CATALOG_PRODUCT_UPDATED",
      entityType: "product",
      entityId: productId,
      before,
      after,
    });
    return after;
  });
}

export async function getBranch(branchId: string): Promise<AdminBranch> {
  const branch = await repo.getBranch(pool, branchId);
  if (!branch) throw branchNotFound();
  return branch;
}

export async function updateBranch(actor: Actor, branchId: string, body: AdminBranchUpdate): Promise<AdminBranch> {
  // Opening a branch to customers, or closing it, is the owner's call.
  if (body.is_active !== undefined && actor.role !== "super_admin") {
    throw new AppError(403, "FORBIDDEN", "Only super_admin can open or close a branch");
  }
  return withTransaction(async (tx) => {
    const before = await repo.getBranch(tx, branchId, { lock: true });
    if (!before) throw branchNotFound();
    await repo.updateBranch(tx, branchId, body);
    const after = (await repo.getBranch(tx, branchId))!;
    await audit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      branchId,
      action: "BRANCH_UPDATED",
      entityType: "branch",
      entityId: branchId,
      before,
      after,
    });
    return after;
  });
}

export const listBranches = (): Promise<SuperBranch[]> => repo.listAllBranches(pool);

async function insertAdmin(tx: Tx, actor: Actor, branchId: string, admin: NewBranchAdmin): Promise<BranchAdminAccount> {
  const passwordHash = await bcrypt.hash(admin.password, 10);
  let account: BranchAdminAccount;
  try {
    account = await repo.insertBranchAdmin(tx, {
      branchId,
      name: admin.name,
      phone: admin.phone,
      email: admin.email ?? null,
      passwordHash,
    });
  } catch (err) {
    // The whole transaction rolls back, so a new branch is never left without its admin.
    if ((err as { code?: string }).code === "23505") {
      throw new AppError(409, "ACCOUNT_EXISTS", "Phone number or email is already registered");
    }
    throw err;
  }
  await audit(tx, {
    actorId: actor.id,
    actorRole: actor.role,
    branchId,
    action: "BRANCH_ADMIN_CREATED",
    entityType: "user",
    entityId: account.id,
    after: { id: account.id, role: "branch_admin", branch_id: branchId },
  });
  return account;
}

export async function createBranch(
  actor: Actor,
  input: {
    name: string;
    lat: number;
    lng: number;
    service_radius_m: number;
    is_active: boolean;
    template_branch_id: string;
    admin: NewBranchAdmin;
  },
): Promise<SuperBranch> {
  return withTransaction(async (tx) => {
    const templateId = input.template_branch_id;
    const id = await repo.insertBranch(tx, {
      name: input.name,
      lat: input.lat,
      lng: input.lng,
      serviceRadiusM: input.service_radius_m,
      isActive: input.is_active,
      templateId,
    });
    if (!id) throw new AppError(404, "BRANCH_NOT_FOUND", "Template branch not found");

    const pricing = await repo.copyPricingConfig(tx, id, templateId);
    const limits = await repo.copyLimits(tx, id, templateId);
    if (pricing === 0 || limits === 0) {
      throw new AppError(409, "TEMPLATE_INCOMPLETE", "Template branch has no delivery pricing or order limits");
    }
    await repo.copyProducts(tx, id, templateId);

    await audit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      branchId: id,
      action: "BRANCH_CREATED",
      entityType: "branch",
      entityId: id,
      after: { ...input, admin: undefined, id },
    });
    await insertAdmin(tx, actor, id, input.admin);
    return (await repo.listAllBranches(tx, id))[0]!;
  });
}

export async function updateBranchAdmin(
  actor: Actor,
  userId: string,
  body: UpdateBranchAdmin,
): Promise<{ admin: BranchAdminAccount; branch_id: string }> {
  return withTransaction(async (tx) => {
    const before = await repo.lockBranchAdmin(tx, userId);
    if (!before) throw new AppError(404, "ADMIN_NOT_FOUND", "Branch admin not found");
    if (body.move_to_branch_id && !(await repo.getBranch(tx, body.move_to_branch_id))) throw branchNotFound();

    let after: Awaited<ReturnType<typeof repo.updateBranchAdmin>>;
    try {
      after = await repo.updateBranchAdmin(tx, userId, {
        name: body.name,
        phone: body.phone,
        email: body.email,
        passwordHash: body.password ? await bcrypt.hash(body.password, 10) : undefined,
        isActive: body.is_active,
        branchId: body.move_to_branch_id,
      });
    } catch (err) {
      if ((err as { code?: string }).code === "23505") {
        throw new AppError(409, "ACCOUNT_EXISTS", "Phone number or email is already registered");
      }
      throw err;
    }
    // The access token carries the branch, so a move must end the old sessions too.
    const signOut = body.password !== undefined || after.is_active === false || after.branch_id !== before.branch_id;
    if (signOut) await repo.revokeUserSessions(tx, userId);

    // Never the password, not even hashed.
    await audit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      branchId: after.branch_id,
      action: "BRANCH_ADMIN_UPDATED",
      entityType: "user",
      entityId: userId,
      before,
      after: { ...after, password_changed: body.password !== undefined, signed_out: signOut },
    });
    const { branch_id, ...admin } = after;
    return { admin, branch_id };
  });
}

export async function createBranchAdmin(actor: Actor, branchId: string, admin: NewBranchAdmin): Promise<BranchAdminAccount> {
  return withTransaction(async (tx) => {
    if (!(await repo.getBranch(tx, branchId, { lock: true }))) throw branchNotFound();
    return insertAdmin(tx, actor, branchId, admin);
  });
}
