import { useState } from "react";
import { PhotoZoom } from "@2m/ui";

interface Props {
  title: string;
  photoUrl: string;
  caption: string;
  onImageError: () => void;
}

// A photo the courier took, in its own card; pressing it fills the screen.
export function ProofPhoto({ title, photoUrl, caption, onImageError }: Props) {
  const [zoom, setZoom] = useState(false);
  return (
    <section className="card animate-rise space-y-3 text-sm">
      <h2 className="t-title">{title}</h2>
      <button type="button" onClick={() => setZoom(true)} className="block w-full overflow-hidden rounded-md border border-border" aria-label="Perbesar foto">
        <img
          src={photoUrl}
          alt={title}
          onError={onImageError}
          className="max-h-72 w-full object-cover transition-transform duration-300 ease-settle hover:scale-[1.02]"
        />
      </button>
      <p className="t-label">{caption}</p>
      {zoom && <PhotoZoom src={photoUrl} alt={title} onError={onImageError} onClose={() => setZoom(false)} />}
    </section>
  );
}
