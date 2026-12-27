import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  PROMO_BADGE_MAX,
  PROMO_BODY_MAX,
  PROMO_CTA_MAX,
  PROMO_LAYOUTS,
  PROMO_TITLE_MAX,
  type AdminPromoBanner,
  type PromoBannerInput,
  type PromoFrame,
  type PromoLayout,
  type PromoLinkType,
  type PromoStyle,
} from "@2m/shared";
import { DEFAULT_FRAME, inkOf, type PromoDevice } from "@2m/promo";
import { DatePicker } from "../../components/DatePicker";
import { Dialog } from "../../components/Dialog";
import { IconAlert, IconChevronLeft } from "../../components/Icons";
import { Segmented } from "../../components/Segmented";
import { Select } from "../../components/Select";
import { api, errorMessage } from "../../lib/api";
import { useToast } from "../../lib/toast";
import { cn } from "../../lib/utils";
import { BannerPreview } from "./BannerPreview";
import { BackgroundPicker, DragPhoto, FrameControls, PhotoField } from "./controls";
import { inputOf, usePhoto, type LoadedPhoto } from "./hooks";
import { loadImage, readFacts, shadeNeeded, SMALL_WIDTH, startFrames } from "./image";
import { ProductPicker } from "./ProductPicker";

type Draft = Omit<PromoBannerInput, "branch_id"> & { image_url: string | null; phone_image_url: string | null };

const NEW: Draft = {
  is_active: true,
  starts_on: null,
  ends_on: null,
  layout: "photo",
  badge: "",
  title: "",
  body: "",
  cta_label: "Lihat promo",
  link_type: "products",
  link_value: null,
  image_key: null,
  phone_image_key: null,
  image_url: null,
  phone_image_url: null,
  style: {
    background: "logo",
    text_color: "auto",
    text_x: "left",
    text_y: "middle",
    title_size: "m",
    shade: 45,
    desktop: DEFAULT_FRAME,
    phone: DEFAULT_FRAME,
  },
};

const STYLES: Record<PromoLayout, { name: string; hint: string }> = {
  photo: { name: "Foto penuh", hint: "Teks di atas foto" },
  split: { name: "Foto + teks", hint: "Teks di samping foto" },
  poster: { name: "Poster jadi", hint: "Tulisan sudah ada di gambar" },
};

const LINKS: { value: PromoLinkType; label: string }[] = [
  { value: "products", label: "Daftar semua produk" },
  { value: "discount", label: "Daftar produk diskon" },
  { value: "category", label: "Satu kategori" },
  { value: "product", label: "Satu produk" },
  { value: "none", label: "Tidak ada tautan" },
];

const X = ["left", "center", "right"] as const;
const Y = ["top", "middle", "bottom"] as const;
const X_NAMES = { left: "kiri", center: "tengah", right: "kanan" } as const;
const Y_NAMES = { top: "Atas", middle: "Tengah", bottom: "Bawah" } as const;

// A small drawing of each style, so the choice is clear before there is a photo.
function StyleSketch({ layout }: { layout: PromoLayout }) {
  const bars = (ink: string) => (
    <>
      <rect x="8" y="16" width="34" height="5" rx="2.5" fill={ink} />
      <rect x="8" y="25" width="24" height="5" rx="2.5" fill={ink} opacity="0.7" />
      <rect x="8" y="36" width="18" height="7" rx="3.5" fill={ink} />
    </>
  );
  const scene = "M0 56V44l18-14 14 11 20-20 24 22 12-9 24 18v4z";
  return (
    <svg viewBox="0 0 112 56" aria-hidden="true" className="w-full overflow-hidden rounded-xl bg-rail">
      {layout === "photo" && (
        <>
          <path d={scene} fill="hsl(var(--rail-foreground) / 0.22)" />
          <circle cx="88" cy="16" r="7" fill="hsl(var(--rail-foreground) / 0.3)" />
          {bars("hsl(var(--rail-foreground))")}
        </>
      )}
      {layout === "split" && (
        <>
          <rect x="62" y="6" width="44" height="44" rx="7" fill="hsl(var(--rail-foreground) / 0.26)" />
          <path d="M66 46l12-14 8 8 7-7 9 13z" fill="hsl(var(--rail-foreground) / 0.5)" />
          {bars("hsl(var(--rail-foreground))")}
        </>
      )}
      {layout === "poster" && (
        <>
          <path d={scene} fill="hsl(var(--rail-foreground) / 0.16)" />
          <text x="56" y="34" textAnchor="middle" fontSize="20" fontWeight="800" fill="hsl(var(--rail-foreground))">
            PROMO
          </text>
        </>
      )}
    </svg>
  );
}

function Panel({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="card flex flex-col gap-4">
      <div>
        <h3 className="t-title">{title}</h3>
        {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function TextField({
  label,
  value,
  max,
  onChange,
  placeholder,
  invalid,
}: {
  label: string;
  value: string;
  max: number;
  onChange: (v: string) => void;
  placeholder?: string;
  invalid?: boolean;
}) {
  return (
    <label className="field-label flex flex-col gap-1.5">
      <span className="flex items-baseline justify-between gap-3">
        {label}
        <span className={cn("t-label tabular-nums", value.length >= max && "text-warning")}>
          {value.length}/{max}
        </span>
      </span>
      <input className="field" value={value} maxLength={max} placeholder={placeholder} aria-invalid={invalid} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function PlacePicker({ style, noCenter, onChange }: { style: PromoStyle; noCenter: boolean; onChange: (s: Partial<PromoStyle>) => void }) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const sides = X.filter((x) => !noCenter || x !== "center");
    const x = sides[Math.min(sides.length - 1, Math.max(0, sides.indexOf(style.text_x) + step[0]!))]!;
    const y = Y[Math.min(2, Math.max(0, Y.indexOf(style.text_y) + step[1]!))]!;
    onChange({ text_x: x, text_y: y });
    e.currentTarget.querySelector<HTMLElement>(`[data-place="${x}-${y}"]`)?.focus();
  };
  return (
    <div className="promo-place" role="radiogroup" aria-label="Posisi teks" onKeyDown={onKeyDown}>
      {Y.flatMap((y) =>
        X.map((x) => {
          const on = style.text_x === x && style.text_y === y;
          return (
            <button
              key={`${x}-${y}`}
              type="button"
              role="radio"
              data-place={`${x}-${y}`}
              aria-checked={on}
              aria-label={`${Y_NAMES[y]} ${X_NAMES[x]}`}
              tabIndex={on ? 0 : -1}
              disabled={noCenter && x === "center"}
              onClick={() => onChange({ text_x: x, text_y: y })}
            />
          );
        }),
      )}
    </div>
  );
}

/** Adds or changes one event banner. Both previews are the shop's own banner, and the photo is dragged right in them. */
export function BannerEditor({
  branchId,
  banner,
  categories,
  wide,
  onSaved,
  onClose,
}: {
  branchId: string;
  // null adds a new one
  banner: AdminPromoBanner | null;
  categories: string[];
  // The shop has no product column now, so the banner runs the full width
  wide: boolean;
  onSaved: (banner: AdminPromoBanner) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const [first] = useState<Draft>(() =>
    banner ? { ...inputOf(banner), image_url: banner.image_url, phone_image_url: banner.phone_image_url } : NEW,
  );
  const [draft, setDraft] = useState<Draft>(first);
  const [productName, setProductName] = useState(banner?.link_product ?? null);
  const [picking, setPicking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [uploads, setUploads] = useState(0);
  const [tried, setTried] = useState(false);
  const refs = { desktop: useRef<HTMLImageElement>(null), phone: useRef<HTMLImageElement>(null) };
  const main = usePhoto(draft.image_url);
  const phoneOnly = usePhoto(draft.phone_image_url);

  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  const patchStyle = (s: Partial<PromoStyle>) => setDraft((d) => ({ ...d, style: { ...d.style, ...s } }));
  const setFrame = (device: PromoDevice) => (frame: PromoFrame) => patchStyle({ [device]: frame });
  const onBusy = (busy: boolean) => setUploads((n) => n + (busy ? 1 : -1));

  const photoOf = (device: PromoDevice): LoadedPhoto | null => (device === "phone" && draft.phone_image_url ? phoneOnly : main);
  const shown = { ...draft, title: draft.title || "Judul banner" };
  const { style, layout } = draft;
  const dirty = JSON.stringify(draft) !== JSON.stringify(first);

  // The new photo starts well framed for the chosen style, with enough shade to read the text on it.
  async function placePhoto(slot: "main" | "phone", photo: { key: string; url: string } | null) {
    if (slot === "phone") {
      if (!photo) return patch({ phone_image_key: null, phone_image_url: null });
      const facts = readFacts(await loadImage(photo.url));
      setDraft((d) => ({ ...d, phone_image_key: photo.key, phone_image_url: photo.url, style: { ...d.style, phone: startFrames(d.layout, facts).phone } }));
      return;
    }
    if (!photo) {
      setDraft((d) => ({ ...d, image_key: null, image_url: null, style: { ...d.style, background: d.style.background === "blur" ? "logo" : d.style.background } }));
      return;
    }
    const img = await loadImage(photo.url);
    const facts = readFacts(img);
    setDraft((d) => {
      const frames = startFrames(d.layout, facts);
      const next: PromoStyle = { ...d.style, desktop: frames.desktop, phone: d.phone_image_key ? d.style.phone : frames.phone };
      if (d.layout === "photo") next.shade = Math.max(20, shadeNeeded(img, next, "desktop"), shadeNeeded(img, next, "phone"));
      if (d.layout === "poster") next.background = "blur";
      return { ...d, image_key: photo.key, image_url: photo.url, style: next };
    });
  }

  function chooseStyle(next: PromoLayout) {
    if (next === layout) return;
    patch({ layout: next });
    if (next !== "poster" && style.background === "blur") patchStyle({ background: "logo" });
    if (draft.image_key && draft.image_url) {
      placePhoto("main", { key: draft.image_key, url: draft.image_url }).catch((err: unknown) => toast("error", errorMessage(err)));
    }
  }

  const needed = (["desktop", "phone"] as const).map((device) => {
    const photo = photoOf(device);
    return layout === "photo" && photo ? shadeNeeded(photo.img, style, device) : 0;
  });
  const shadeWanted = Math.max(...needed);
  const hardToRead = shadeWanted > style.shade;

  const small = layout !== "split" && main !== null && main.facts.width < SMALL_WIDTH;

  const missing = [
    !draft.title.trim() && (layout === "poster" ? "nama banner" : "judul"),
    layout !== "split" && !draft.image_key && "foto",
    (draft.link_type === "category" || draft.link_type === "product") && !draft.link_value && "tujuan tautan",
    draft.starts_on && draft.ends_on && draft.starts_on > draft.ends_on && "tanggal selesai setelah tanggal mulai",
  ].filter((m): m is string => Boolean(m));

  const save = useMutation({
    mutationFn: async () => {
      const body: PromoBannerInput = { ...draft, branch_id: branchId };
      return banner
        ? (await api.put<AdminPromoBanner>(`/admin/promo/banners/${banner.id}`, body)).data
        : (await api.post<AdminPromoBanner>("/admin/promo/banners", body)).data;
    },
    onSuccess: (saved) => {
      toast("success", `Banner “${saved.title}” disimpan`);
      onSaved(saved);
    },
  });
  const submit = () => {
    setTried(true);
    if (missing.length === 0 && uploads === 0) save.mutate();
  };

  const leave = () => (dirty ? setLeaving(true) : onClose());

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-secondary btn-sm" onClick={leave}>
          <IconChevronLeft aria-hidden="true" /> Kembali
        </button>
        <h2 className="t-title text-xl">{banner ? "Ubah banner" : "Banner baru"}</h2>
        <div className="ml-auto flex items-center gap-2">
          <button type="button" className="btn btn-primary" disabled={save.isPending || uploads > 0 || (banner !== null && !dirty)} onClick={submit}>
            {save.isPending ? "Menyimpan…" : uploads > 0 ? "Mengunggah…" : "Simpan"}
          </button>
        </div>
      </div>
      {tried && missing.length > 0 && (
        <p className="alert-box" role="alert">
          Belum bisa disimpan. Lengkapi {missing.join(", ")}.
        </p>
      )}
      {save.isError && (
        <p className="alert-box" role="alert">
          {errorMessage(save.error)}
        </p>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="flex min-w-0 flex-col gap-5 xl:order-last xl:sticky xl:top-24 xl:self-start">
          <Panel title="Tampilan di toko" hint={draft.image_url ? "Geser foto langsung di bawah ini untuk mengatur bagian yang terlihat." : "Pratinjau ini sama persis dengan yang dilihat pelanggan."}>
            {(["desktop", "phone"] as const).map((device) => {
              const label = device === "desktop" ? "di komputer" : "di HP";
              const photo = photoOf(device);
              const preview = <BannerPreview banner={shown} device={device} wide={wide} imgRef={refs[device]} />;
              return (
                <div key={device} className="flex flex-col gap-3">
                  <p className="field-label">{device === "desktop" ? "Komputer" : "HP"}</p>
                  <div className={device === "phone" ? "w-full max-w-[21.5rem]" : undefined}>
                    {photo ? (
                      <DragPhoto imgRef={refs[device]} frame={style[device]} onFrame={setFrame(device)} label={`Foto ${label}`}>
                        {preview}
                      </DragPhoto>
                    ) : (
                      preview
                    )}
                  </div>
                  {photo && <FrameControls frame={style[device]} onFrame={setFrame(device)} label={label} />}
                </div>
              );
            })}
            {hardToRead && (
              <div className="note-rail flex flex-wrap items-center gap-3 text-sm" role="status">
                <IconAlert className="shrink-0 text-lg" />
                <span className="min-w-0 flex-1 basis-48">Teks sulit dibaca di atas foto ini.</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => patchStyle({ shade: shadeWanted })}>
                  Perjelas teks
                </button>
              </div>
            )}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <Panel title="Gaya tampilan">
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Gaya tampilan">
              {PROMO_LAYOUTS.map((l) => (
                <button key={l} type="button" role="radio" aria-checked={layout === l} className="promo-style" onClick={() => chooseStyle(l)}>
                  <StyleSketch layout={l} />
                  <span className="px-0.5">
                    <span className="block text-sm font-bold leading-snug">{STYLES[l].name}</span>
                    <span className="t-label mt-0.5 block">{STYLES[l].hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </Panel>

          <Panel title="Foto">
            <PhotoField
              branchId={branchId}
              url={draft.image_url}
              onChange={(p) => placePhoto("main", p)}
              onBusy={onBusy}
              emptyLabel={layout === "split" ? "Foto produk atau suasana. Boleh kosong." : "JPG, PNG atau WebP. Paling pas 2000 × 1000 piksel."}
              hint={main ? `${main.facts.width} × ${main.facts.height} piksel` : "Memuat foto…"}
            />
            {small && (
              <p className="note-rail text-sm" role="status">
                Lebar foto hanya {main.facts.width} piksel, jadi bisa terlihat buram di komputer. Pakai foto minimal {SMALL_WIDTH} piksel bila ada.
              </p>
            )}
            {draft.image_url && (
              <>
                <p className="field-label -mb-2">Foto khusus HP (opsional)</p>
                <PhotoField
                  branchId={branchId}
                  url={draft.phone_image_url}
                  onChange={(p) => placePhoto("phone", p)}
                  onBusy={onBusy}
                  emptyLabel="Kosongkan untuk memakai foto yang sama. Isi bila tulisan di poster terlalu kecil di HP."
                  hint={phoneOnly ? `${phoneOnly.facts.width} × ${phoneOnly.facts.height} piksel` : "Memuat foto…"}
                />
              </>
            )}
          </Panel>

          <Panel title="Warna latar" hint={layout === "photo" ? "Terlihat di sekitar foto bila foto ditampilkan utuh." : undefined}>
            <BackgroundPicker value={style.background} onChange={(background) => patchStyle({ background })} photo={draft.image_url} colors={main?.facts.colors ?? []} />
          </Panel>

          {layout === "poster" ? (
            <Panel title="Nama banner" hint="Tidak tampil di gambar. Dibacakan untuk pelanggan yang memakai pembaca layar.">
              <TextField label="Nama" value={draft.title} max={PROMO_TITLE_MAX} placeholder="Promo akhir tahun, diskon sampai 30%" invalid={tried && !draft.title.trim()} onChange={(title) => patch({ title })} />
            </Panel>
          ) : (
            <Panel title="Teks">
              <TextField label="Judul" value={draft.title} max={PROMO_TITLE_MAX} placeholder="Promo akhir tahun" invalid={tried && !draft.title.trim()} onChange={(title) => patch({ title })} />
              <TextField label="Keterangan (opsional)" value={draft.body} max={PROMO_BODY_MAX} placeholder="Diskon minyak dan beras sampai 31 Desember" onChange={(body) => patch({ body })} />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TextField label="Label kecil (opsional)" value={draft.badge} max={PROMO_BADGE_MAX} placeholder="Minggu ini saja" onChange={(badge) => patch({ badge })} />
                <TextField label="Tulisan tombol" value={draft.cta_label} max={PROMO_CTA_MAX} placeholder="Lihat promo" onChange={(cta_label) => patch({ cta_label })} />
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-4">
                <div className="flex flex-col gap-1.5">
                  <span className="field-label">Posisi teks</span>
                  <PlacePicker style={style} noCenter={layout === "split" && draft.image_url !== null} onChange={patchStyle} />
                </div>
                <div className="flex min-w-60 flex-1 flex-col gap-4">
                  <div className="flex flex-col gap-1.5">
                    <span className="field-label">Ukuran judul</span>
                    <Segmented
                      label="Ukuran judul"
                      value={style.title_size}
                      onChange={(title_size) => patchStyle({ title_size })}
                      items={[
                        { id: "s", label: "Kecil" },
                        { id: "m", label: "Sedang" },
                        { id: "l", label: "Besar" },
                      ]}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className="field-label">Warna teks</span>
                    <Segmented
                      label="Warna teks"
                      value={style.text_color}
                      onChange={(text_color) => patchStyle({ text_color })}
                      items={[
                        { id: "auto", label: "Otomatis" },
                        { id: "light", label: "Putih" },
                        { id: "dark", label: "Gelap" },
                      ]}
                    />
                  </div>
                </div>
              </div>
              {layout === "photo" && (
                <label className="field-label flex items-center gap-3">
                  {inkOf(style, true) === "light" ? "Lapisan gelap" : "Lapisan terang"}
                  <input
                    type="range"
                    className="h-11 min-w-0 flex-1 accent-primary"
                    min={0}
                    max={90}
                    step={5}
                    value={style.shade}
                    onChange={(e) => patchStyle({ shade: Number(e.target.value) })}
                  />
                  <span className="w-11 text-right tabular-nums text-foreground">{style.shade}%</span>
                </label>
              )}
            </Panel>
          )}

          <Panel title="Saat ditekan">
            <Select
              label="Tujuan"
              className="w-full"
              value={draft.link_type}
              options={LINKS}
              onChange={(link_type) => {
                patch({ link_type, link_value: null });
                setProductName(null);
                if (link_type === "product") setPicking(true);
              }}
            />
            {draft.link_type === "category" && (
              <Select
                label="Kategori"
                className="w-full"
                value={draft.link_value ?? ""}
                options={[{ value: "", label: "Pilih kategori", disabled: true }, ...categories.map((c) => ({ value: c, label: c.charAt(0).toUpperCase() + c.slice(1) }))]}
                onChange={(link_value) => patch({ link_value })}
              />
            )}
            {draft.link_type === "product" && (
              <div className="flex flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1 truncate font-bold">{productName ?? "Belum ada produk"}</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPicking(true)}>
                  {draft.link_value ? "Ganti produk" : "Pilih produk"}
                </button>
              </div>
            )}
          </Panel>

          <Panel title="Jadwal" hint="Kosongkan bila banner tampil terus. Kedua tanggal ikut dihitung.">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="field-label">Mulai</span>
                <DatePicker label="Mulai" placeholder="Langsung tampil" clearLabel="Langsung" value={draft.starts_on} onChange={(starts_on) => patch({ starts_on })} className="w-full" />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="field-label">Selesai</span>
                <DatePicker label="Selesai" placeholder="Tanpa batas" clearLabel="Tanpa batas" value={draft.ends_on} onChange={(ends_on) => patch({ ends_on })} className="w-full" />
              </div>
            </div>
            <label className="option-row" data-selected={draft.is_active}>
              <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={draft.is_active} onChange={(e) => patch({ is_active: e.target.checked })} />
              Tampilkan di toko
            </label>
          </Panel>
        </div>
      </div>

      {picking && (
        <ProductPicker
          branchId={branchId}
          title="Pilih produk tujuan"
          onPick={(p) => {
            patch({ link_type: "product", link_value: p.id });
            setProductName(p.name);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
      {leaving && (
        <Dialog title="Buang perubahan?">
          <p className="text-muted-foreground">Perubahan di banner ini belum disimpan.</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setLeaving(false)}>
              Lanjut mengubah
            </button>
            <button type="button" className="btn btn-danger" onClick={onClose}>
              Buang
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
