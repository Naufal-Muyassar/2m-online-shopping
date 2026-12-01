import { useEffect, useState } from "react";
import axios from "axios";
import type { ChatImageUploadResponse } from "@2m/shared";
import { api } from "../../lib/api";
import { compressImage } from "../../lib/image";

export interface PhotoDraft {
  blob: Blob;
  url: string;
  // Set once uploaded, so a retried send does not upload the same photo again.
  key?: string;
}

// The photo picked for the next chat message. It is shrunk to a JPEG on pick and uploaded on send.
export function usePhotoDraft(threadId: string) {
  const [draft, setDraft] = useState<PhotoDraft | null>(null);
  const [preparing, setPreparing] = useState(false);

  useEffect(
    () => () => {
      if (draft) URL.revokeObjectURL(draft.url);
    },
    [draft],
  );
  useEffect(() => {
    setDraft(null);
  }, [threadId]);

  async function pick(file: File) {
    setPreparing(true);
    try {
      const blob = await compressImage(file);
      setDraft({ blob, url: URL.createObjectURL(blob) });
    } finally {
      setPreparing(false);
    }
  }

  async function upload(): Promise<string | undefined> {
    if (!draft) return undefined;
    if (draft.key) return draft.key;
    const target = (await api.post<ChatImageUploadResponse>(`/chat/threads/${threadId}/image-upload-url`)).data;
    try {
      await axios.put(target.upload_url, draft.blob, { headers: { "Content-Type": "image/jpeg" } });
    } catch {
      throw new Error("Unggah foto gagal. Periksa koneksi lalu coba lagi.");
    }
    draft.key = target.image_key;
    return target.image_key;
  }

  return { draft, preparing, pick, upload, clear: () => setDraft(null) };
}
