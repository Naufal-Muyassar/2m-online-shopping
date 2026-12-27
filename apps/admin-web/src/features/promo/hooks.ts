import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import type { AdminPromoBanner, AdminPromoResponse, PromoBannerInput, PromoImageUploadResponse } from "@2m/shared";
import { api } from "../../lib/api";
import { loadImage, readFacts, type PhotoFacts, type PreparedPhoto } from "./image";

const PROMO_KEY = "admin-promo";

export function usePromo(branchId: string) {
  return useQuery({
    queryKey: [PROMO_KEY, branchId],
    queryFn: async () => (await api.get<AdminPromoResponse>("/admin/promo", { params: { branch_id: branchId } })).data,
  });
}

/** Puts a server answer in the cache, or reloads when there is none. */
export function usePromoCache(branchId: string) {
  const qc = useQueryClient();
  const key = [PROMO_KEY, branchId];
  return {
    set: (update: (old: AdminPromoResponse) => AdminPromoResponse) =>
      qc.setQueryData<AdminPromoResponse>(key, (old) => (old ? update(old) : old)),
    reload: () => qc.invalidateQueries({ queryKey: key }),
  };
}

export async function uploadPhoto(branchId: string, photo: PreparedPhoto): Promise<{ key: string; url: string }> {
  const body = { branch_id: branchId, content_type: photo.type };
  const target = (await api.post<PromoImageUploadResponse>("/admin/promo/image-upload-url", body)).data;
  try {
    await axios.put(target.upload_url, photo.blob, { headers: { "Content-Type": photo.type } });
  } catch {
    throw new Error("Unggah gagal. Periksa koneksi lalu coba lagi.");
  }
  return { key: target.key, url: target.url };
}

/** The whole banner as the API takes it. */
export const inputOf = ({ id: _id, image_url: _image, phone_image_url: _phone, link_product: _product, ...rest }: AdminPromoBanner): PromoBannerInput => rest;

export interface LoadedPhoto {
  img: HTMLImageElement;
  facts: PhotoFacts;
}

/** The decoded photo and what the editor reads from it; null until it has loaded, or when it cannot be read. */
export function usePhoto(src: string | null): LoadedPhoto | null {
  const [loaded, setLoaded] = useState<{ src: string; photo: LoadedPhoto } | null>(null);
  useEffect(() => {
    if (!src) return;
    let stale = false;
    loadImage(src).then(
      (img) => !stale && setLoaded({ src, photo: { img, facts: readFacts(img) } }),
      () => undefined,
    );
    return () => {
      stale = true;
    };
  }, [src]);
  return loaded && loaded.src === src ? loaded.photo : null;
}
