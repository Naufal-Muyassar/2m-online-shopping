import {
  PROMO_BANNERS_MAX,
  PROMO_BANNERS_SHOWN,
  PROMO_SHELF_MAX,
  type AdminPromoBanner,
  type AdminPromoPhoto,
  type AdminPromoResponse,
  type HomePromoResponse,
  type PromoBannerInput,
  type PromoImageType,
  type PromoImageUploadResponse,
  type PromoPhotoInput,
  type PromoProduct,
  type PromoShelfInput,
  type PromoShelfSource,
  type Role,
} from "@2m/shared";
import { audit } from "../../shared/audit";
import { pool, withTransaction, type Tx } from "../../shared/db";
import { AppError } from "../../shared/errors";
import { objectExists, presignPut, promoImageKey, promoImageUrl } from "../../shared/storage";
import { listProductsByIds } from "../catalog/repo";
import { stockStatusOf } from "../catalog/stock";
import * as repo from "./repo";

export interface Actor {
  id: string;
  role: Role;
}

const bannerNotFound = () => new AppError(404, "BANNER_NOT_FOUND", "Banner not found in this branch");
const productNotFound = () => new AppError(404, "PRODUCT_NOT_FOUND", "Product not found in this branch");

const DEFAULT_SHELF: repo.ShelfRow = { is_active: true, title: "Terlaris", source: "best_seller", product_ids: [] };

// Sold-out products are left out of the shop's column, so more candidates are read than are shown.
const CANDIDATES = PROMO_SHELF_MAX * 2;

// Counting a month of orders on every visit to the shop is a waste: the ranking barely moves within minutes.
const BEST_SELLERS_TTL_MS = 10 * 60_000;
const bestSellers = new Map<string, { at: number; ids: Promise<string[]> }>();

function bestSellerIds(branchId: string): Promise<string[]> {
  const cached = bestSellers.get(branchId);
  if (cached && Date.now() - cached.at < BEST_SELLERS_TTL_MS) return cached.ids;
  const ids = repo.bestSellerIds(pool, branchId, CANDIDATES);
  bestSellers.set(branchId, { at: Date.now(), ids });
  ids.catch(() => bestSellers.delete(branchId));
  return ids;
}

const idsOf = (branchId: string, source: PromoShelfSource, picked: string[]): Promise<string[]> =>
  source === "manual" ? Promise.resolve(picked) : source === "discount" ? repo.discountIds(pool, branchId, CANDIDATES) : bestSellerIds(branchId);

async function productsOf(branchId: string, ids: string[], photos: AdminPromoPhoto[]): Promise<PromoProduct[]> {
  const byProduct = new Map(photos.map(({ product_id, image_key: _key, ...photo }) => [product_id, photo]));
  return (await listProductsByIds(pool, branchId, ids)).map((r) => ({
    ...r,
    stock_status: stockStatusOf(r.sellable_qty),
    photo: byProduct.get(r.id) ?? null,
  }));
}

export async function homePromo(branchId: string): Promise<HomePromoResponse> {
  const [banners, saved, photos] = await Promise.all([
    repo.listLiveBanners(pool, branchId, PROMO_BANNERS_SHOWN),
    repo.getShelf(pool, branchId),
    repo.listPhotos(pool, branchId),
  ]);
  const shelf = saved ?? DEFAULT_SHELF;
  if (!shelf.is_active) return { banners, shelf: null };
  const products = (await productsOf(branchId, await idsOf(branchId, shelf.source, shelf.product_ids), photos))
    .filter((p) => p.sellable_qty > 0)
    .slice(0, PROMO_SHELF_MAX);
  return { banners, shelf: products.length > 0 ? { title: shelf.title, source: shelf.source, products } : null };
}

export async function getPromo(branchId: string): Promise<AdminPromoResponse> {
  const [banners, saved, photos] = await Promise.all([
    repo.listBanners(pool, branchId),
    repo.getShelf(pool, branchId),
    repo.listPhotos(pool, branchId),
  ]);
  const shelf = saved ?? DEFAULT_SHELF;
  const bySource = async (source: PromoShelfSource) =>
    (await productsOf(branchId, await idsOf(branchId, source, shelf.product_ids), photos)).slice(0, PROMO_SHELF_MAX);
  const [discount, best_seller, manual] = await Promise.all([bySource("discount"), bySource("best_seller"), bySource("manual")]);
  return {
    banners,
    shelf: { is_active: shelf.is_active, title: shelf.title, source: shelf.source, products: { discount, best_seller, manual } },
    photos,
  };
}

// The browser PUTs the photo straight to storage; the key is saved with the banner or product afterwards.
export async function imageUpload(type: PromoImageType): Promise<PromoImageUploadResponse> {
  const key = promoImageKey(type);
  return { upload_url: await presignPut(key, type), key, url: promoImageUrl(key) };
}

// A key that was not saved before must point at an uploaded object, or the shop would show a broken image.
async function assertUploaded(keys: (string | null)[], existing: (string | null)[] = []): Promise<void> {
  const fresh = keys.filter((k): k is string => k !== null && !existing.includes(k));
  const found = await Promise.all(fresh.map(objectExists));
  if (found.some((ok) => !ok)) throw new AppError(422, "IMAGE_NOT_UPLOADED", "An image has not finished uploading");
}

async function assertLink(tx: Tx, branchId: string, b: PromoBannerInput): Promise<void> {
  if (b.link_type === "product" && (await repo.countSold(tx, branchId, [b.link_value!])) === 0) throw productNotFound();
  if (b.link_type === "category" && !(await repo.categorySold(tx, branchId, b.link_value!))) {
    throw new AppError(404, "CATEGORY_NOT_FOUND", "This branch sells nothing in that category");
  }
}

const log = (tx: Tx, actor: Actor, branchId: string, action: string, entity: [type: string, id: string], before?: unknown, after?: unknown) =>
  audit(tx, { actorId: actor.id, actorRole: actor.role, branchId, action, entityType: entity[0], entityId: entity[1], before, after });

export async function createBanner(actor: Actor, branchId: string, body: PromoBannerInput): Promise<AdminPromoBanner> {
  await assertUploaded([body.image_key, body.phone_image_key]);
  return withTransaction(async (tx) => {
    if (!(await repo.lockBranch(tx, branchId))) throw new AppError(404, "BRANCH_NOT_FOUND", "Branch not found");
    if ((await repo.listBanners(tx, branchId)).length >= PROMO_BANNERS_MAX) {
      throw new AppError(409, "BANNER_LIMIT_REACHED", `A branch keeps at most ${PROMO_BANNERS_MAX} banners`, { max: PROMO_BANNERS_MAX });
    }
    await assertLink(tx, branchId, body);
    const id = await repo.insertBanner(tx, branchId, body);
    const after = (await repo.getBanner(tx, branchId, id))!;
    await log(tx, actor, branchId, "PROMO_BANNER_CREATED", ["promo_banner", id], undefined, after);
    return after;
  });
}

export async function updateBanner(actor: Actor, branchId: string, id: string, body: PromoBannerInput): Promise<AdminPromoBanner> {
  return withTransaction(async (tx) => {
    const before = await repo.getBanner(tx, branchId, id);
    if (!before) throw bannerNotFound();
    await assertUploaded([body.image_key, body.phone_image_key], [before.image_key, before.phone_image_key]);
    await assertLink(tx, branchId, body);
    await repo.updateBanner(tx, id, body);
    const after = (await repo.getBanner(tx, branchId, id))!;
    await log(tx, actor, branchId, "PROMO_BANNER_UPDATED", ["promo_banner", id], before, after);
    return after;
  });
}

export async function deleteBanner(actor: Actor, branchId: string, id: string): Promise<void> {
  await withTransaction(async (tx) => {
    const before = await repo.getBanner(tx, branchId, id);
    if (!before) throw bannerNotFound();
    await repo.deleteBanner(tx, id);
    await log(tx, actor, branchId, "PROMO_BANNER_DELETED", ["promo_banner", id], before);
  });
}

export async function orderBanners(actor: Actor, branchId: string, ids: string[]): Promise<AdminPromoBanner[]> {
  return withTransaction(async (tx) => {
    await repo.lockBranch(tx, branchId);
    const before = (await repo.listBanners(tx, branchId)).map((b) => b.id);
    // Another admin added or removed a banner since this list was loaded.
    if (before.length !== ids.length || !ids.every((id) => before.includes(id))) {
      throw new AppError(409, "BANNER_LIST_CHANGED", "The banner list changed, reload it");
    }
    await repo.setBannerOrder(tx, branchId, ids);
    await log(tx, actor, branchId, "PROMO_BANNERS_ORDERED", ["branch", branchId], before, ids);
    return repo.listBanners(tx, branchId);
  });
}

export async function saveShelf(actor: Actor, branchId: string, body: PromoShelfInput): Promise<AdminPromoResponse> {
  await withTransaction(async (tx) => {
    if ((await repo.countSold(tx, branchId, body.product_ids)) !== body.product_ids.length) throw productNotFound();
    const before = await repo.getShelf(tx, branchId);
    const after: repo.ShelfRow = { is_active: body.is_active, title: body.title, source: body.source, product_ids: body.product_ids };
    await repo.saveShelf(tx, branchId, after);
    await log(tx, actor, branchId, "PROMO_SHELF_UPDATED", ["branch", branchId], before ?? undefined, after);
  });
  return getPromo(branchId);
}

export async function savePhoto(actor: Actor, branchId: string, productId: string, body: PromoPhotoInput): Promise<AdminPromoPhoto> {
  const find = async () => (await repo.listPhotos(pool, branchId)).find((p) => p.product_id === productId);
  const before = await find();
  await assertUploaded([body.image_key], [before?.image_key ?? null]);
  await withTransaction(async (tx) => {
    if ((await repo.countSold(tx, branchId, [productId])) === 0) throw productNotFound();
    await repo.savePhoto(tx, branchId, productId, body);
    const { image_key, background, frame } = body;
    await log(tx, actor, branchId, "PROMO_PHOTO_UPDATED", ["product", productId], before, { image_key, background, frame });
  });
  return (await find())!;
}

export async function deletePhoto(actor: Actor, branchId: string, productId: string): Promise<void> {
  await withTransaction(async (tx) => {
    if (await repo.deletePhoto(tx, branchId, productId)) {
      await log(tx, actor, branchId, "PROMO_PHOTO_REMOVED", ["product", productId]);
    }
  });
}
