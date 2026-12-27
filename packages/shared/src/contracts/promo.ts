import { z } from "zod";
import { productSchema } from "./customer";

// The shop home: event banners and one product column per branch, set by the admin.
const uuid = z.string().uuid();
const branchIdField = { branch_id: uuid.optional() };

// Saved per branch, and shown at once in the shop: people rarely look past the first few slides.
export const PROMO_BANNERS_MAX = 12;
export const PROMO_BANNERS_SHOWN = 5;
export const PROMO_SHELF_MAX = 12;

export const PROMO_BADGE_MAX = 28;
export const PROMO_TITLE_MAX = 60;
export const PROMO_BODY_MAX = 120;
export const PROMO_CTA_MAX = 24;
export const PROMO_SHELF_TITLE_MAX = 32;

// photo: the photo fills the banner with text over it. split: text beside the photo on a plain colour.
// poster: a finished design, shown as it is without any text over it.
export const PROMO_LAYOUTS = ["photo", "split", "poster"] as const;
export type PromoLayout = (typeof PROMO_LAYOUTS)[number];

// "blur" fills the space around the photo with a soft copy of the photo itself.
export const PROMO_BACKGROUNDS = ["logo", "white", "blue", "coral", "mint", "lilac", "butter", "blur"] as const;
export type PromoBackgroundName = (typeof PROMO_BACKGROUNDS)[number];
export const promoBackgroundSchema = z.union([
  z.enum(PROMO_BACKGROUNDS),
  z
    .string()
    .toLowerCase()
    .regex(/^#[0-9a-f]{6}$/, "Warna harus berupa kode seperti #1a2b3c"),
]);
export type PromoBackground = z.infer<typeof promoBackgroundSchema>;

export const PROMO_ZOOM_MIN = 0.5;
export const PROMO_ZOOM_MAX = 3;
// How a photo sits in its frame. x and y are the focal point in percent: that point stays in view whatever the
// frame's shape. Below 1, zoom leaves room around a photo shown whole.
export const promoFrameSchema = z.object({
  fit: z.enum(["cover", "contain"]),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  zoom: z.number().min(PROMO_ZOOM_MIN).max(PROMO_ZOOM_MAX),
});
export type PromoFrame = z.infer<typeof promoFrameSchema>;

export const promoStyleSchema = z.object({
  background: promoBackgroundSchema,
  // auto follows the background: light text on dark colours and on photos
  text_color: z.enum(["auto", "light", "dark"]),
  text_x: z.enum(["left", "center", "right"]),
  text_y: z.enum(["top", "middle", "bottom"]),
  title_size: z.enum(["s", "m", "l"]),
  // Percent of shade between the photo and the text
  shade: z.number().int().min(0).max(90),
  desktop: promoFrameSchema,
  phone: promoFrameSchema,
});
export type PromoStyle = z.infer<typeof promoStyleSchema>;

// discount and products open the product list; category and product need link_value.
export const PROMO_LINK_TYPES = ["none", "products", "discount", "category", "product"] as const;
export type PromoLinkType = (typeof PROMO_LINK_TYPES)[number];

export const promoBannerSchema = z.object({
  id: uuid,
  layout: z.enum(PROMO_LAYOUTS),
  badge: z.string(),
  title: z.string(),
  body: z.string(),
  cta_label: z.string(),
  link_type: z.enum(PROMO_LINK_TYPES),
  link_value: z.string().nullable(),
  image_url: z.string().nullable(),
  // A photo made for phones; null uses image_url there too
  phone_image_url: z.string().nullable(),
  style: promoStyleSchema,
});
export type PromoBanner = z.infer<typeof promoBannerSchema>;

export const promoPhotoSchema = z.object({
  // null keeps the catalogue photo
  image_url: z.string().nullable(),
  background: promoBackgroundSchema,
  frame: promoFrameSchema,
});
export type PromoPhoto = z.infer<typeof promoPhotoSchema>;

export const promoProductSchema = productSchema.extend({ photo: promoPhotoSchema.nullable() });
export type PromoProduct = z.infer<typeof promoProductSchema>;

export const PROMO_SHELF_SOURCES = ["discount", "best_seller", "manual"] as const;
export type PromoShelfSource = (typeof PROMO_SHELF_SOURCES)[number];

// GET /branches/:id/promo (public). banners: live now, in display order. shelf: null when it is off or empty.
export const homePromoResponseSchema = z.object({
  banners: z.array(promoBannerSchema),
  shelf: z
    .object({ title: z.string(), source: z.enum(PROMO_SHELF_SOURCES), products: z.array(promoProductSchema) })
    .nullable(),
});
export type HomePromoResponse = z.infer<typeof homePromoResponseSchema>;

const dateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), { message: "Tanggal tidak valid" })
  .nullable();

export const adminPromoBannerSchema = promoBannerSchema.extend({
  is_active: z.boolean(),
  // YYYY-MM-DD, shop days in Asia/Jakarta, both inclusive
  starts_on: z.string().nullable(),
  ends_on: z.string().nullable(),
  image_key: z.string().nullable(),
  phone_image_key: z.string().nullable(),
  // Name of the product link_value points at; null for the other link types
  link_product: z.string().nullable(),
});
export type AdminPromoBanner = z.infer<typeof adminPromoBannerSchema>;

export const adminPromoPhotoSchema = promoPhotoSchema.extend({ product_id: uuid, image_key: z.string().nullable() });
export type AdminPromoPhoto = z.infer<typeof adminPromoPhotoSchema>;

// GET /admin/promo (branch_admin, super_admin with branch_id)
export const adminPromoResponseSchema = z.object({
  banners: z.array(adminPromoBannerSchema),
  shelf: z.object({
    is_active: z.boolean(),
    title: z.string(),
    source: z.enum(PROMO_SHELF_SOURCES),
    // What each source would show now; manual holds the hand-picked products in order. Sold-out ones are listed
    // here too, the shop leaves them out.
    products: z.object({
      discount: z.array(promoProductSchema),
      best_seller: z.array(promoProductSchema),
      manual: z.array(promoProductSchema),
    }),
  }),
  photos: z.array(adminPromoPhotoSchema),
});
export type AdminPromoResponse = z.infer<typeof adminPromoResponseSchema>;

// Keys come from POST /admin/promo/image-upload-url. PNG and WebP keep a cut-out background transparent.
export const PROMO_IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
export type PromoImageType = keyof typeof PROMO_IMAGE_TYPES;
export const PROMO_IMAGE_KEY = /^promo\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;
const imageKeyField = z.string().regex(PROMO_IMAGE_KEY, "Kunci gambar tidak dikenal").nullable();
export const promoImageUploadRequestSchema = z.object({
  ...branchIdField,
  content_type: z.enum(["image/jpeg", "image/png", "image/webp"]),
});
export type PromoImageUploadRequest = z.infer<typeof promoImageUploadRequestSchema>;
export const promoImageUploadResponseSchema = z.object({ upload_url: z.string(), key: z.string(), url: z.string() });
export type PromoImageUploadResponse = z.infer<typeof promoImageUploadResponseSchema>;

// POST /admin/promo/banners and PUT /admin/promo/banners/:id: the whole banner every time
export const promoBannerInputSchema = z
  .object({
    ...branchIdField,
    is_active: z.boolean(),
    starts_on: dateField,
    ends_on: dateField,
    layout: z.enum(PROMO_LAYOUTS),
    badge: z.string().trim().max(PROMO_BADGE_MAX),
    // On a poster it is not drawn, only read out by screen readers
    title: z.string().trim().min(1).max(PROMO_TITLE_MAX),
    body: z.string().trim().max(PROMO_BODY_MAX),
    cta_label: z.string().trim().max(PROMO_CTA_MAX),
    link_type: z.enum(PROMO_LINK_TYPES),
    link_value: z.string().trim().min(1).max(80).nullable(),
    image_key: imageKeyField,
    phone_image_key: imageKeyField,
    style: promoStyleSchema,
  })
  .refine((b) => !b.starts_on || !b.ends_on || b.starts_on <= b.ends_on, {
    message: "Tanggal selesai sebelum tanggal mulai",
    path: ["ends_on"],
  })
  .refine((b) => (b.link_type === "category" || b.link_type === "product") === (b.link_value !== null), {
    message: "Tujuan tautan belum dipilih",
    path: ["link_value"],
  })
  .refine((b) => b.link_type !== "product" || uuid.safeParse(b.link_value).success, {
    message: "Produk tidak dikenal",
    path: ["link_value"],
  })
  .refine((b) => b.layout === "split" || b.image_key !== null, { message: "Foto belum dipilih", path: ["image_key"] });
export type PromoBannerInput = z.infer<typeof promoBannerInputSchema>;

// PUT /admin/promo/banners/order: every banner of the branch, in the new order
export const promoBannerOrderSchema = z.object({
  ...branchIdField,
  ids: z
    .array(uuid)
    .min(1)
    .max(PROMO_BANNERS_MAX)
    .refine((ids) => new Set(ids).size === ids.length, { message: "Banner ganda" }),
});
export type PromoBannerOrder = z.infer<typeof promoBannerOrderSchema>;

// PUT /admin/promo/shelf
export const promoShelfInputSchema = z.object({
  ...branchIdField,
  is_active: z.boolean(),
  title: z.string().trim().min(1).max(PROMO_SHELF_TITLE_MAX),
  source: z.enum(PROMO_SHELF_SOURCES),
  product_ids: z
    .array(uuid)
    .max(PROMO_SHELF_MAX)
    .refine((ids) => new Set(ids).size === ids.length, { message: "Produk ganda" }),
});
export type PromoShelfInput = z.infer<typeof promoShelfInputSchema>;

// PUT /admin/promo/products/:id/photo; DELETE goes back to the plain catalogue photo
export const promoPhotoInputSchema = z.object({
  ...branchIdField,
  image_key: imageKeyField,
  background: promoBackgroundSchema,
  frame: promoFrameSchema,
});
export type PromoPhotoInput = z.infer<typeof promoPhotoInputSchema>;
