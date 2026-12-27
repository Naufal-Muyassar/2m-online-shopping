import type { ComponentType, SVGProps } from "react";
import { cn } from "../lib/utils";
import {
  IconCan,
  IconDrink,
  IconEgg,
  IconFlour,
  IconHousehold,
  IconLeaf,
  IconNoodle,
  IconOil,
  IconPackage,
  IconRice,
  IconSnack,
  IconSpice,
} from "./Icons";

type Tone = 1 | 2 | 3 | 4 | 5;

// Each category keeps one icon and one pastel everywhere: side list, product tile, cart row, empty photo.
const LOOKS: Record<string, { Icon: ComponentType<SVGProps<SVGSVGElement>>; tone: Tone }> = {
  beras: { Icon: IconRice, tone: 5 },
  bumbu: { Icon: IconSpice, tone: 2 },
  kaleng: { Icon: IconCan, tone: 4 },
  mie: { Icon: IconNoodle, tone: 3 },
  minuman: { Icon: IconDrink, tone: 1 },
  minyak: { Icon: IconOil, tone: 5 },
  "rumah tangga": { Icon: IconHousehold, tone: 4 },
  sayur: { Icon: IconLeaf, tone: 3 },
  snack: { Icon: IconSnack, tone: 2 },
  telur: { Icon: IconEgg, tone: 5 },
  tepung: { Icon: IconFlour, tone: 1 },
};

/** The pastel for `data-tone`. A category the shop adds later gets a stable one from its name. */
export function categoryTone(category: string): Tone {
  const known = LOOKS[category.toLowerCase()];
  if (known) return known.tone;
  const sum = [...category].reduce((n, ch) => n + ch.charCodeAt(0), 0);
  return ((sum % 5) + 1) as Tone;
}

export function CategoryIcon({ category, className }: { category: string; className?: string }) {
  const Icon = LOOKS[category.toLowerCase()]?.Icon ?? IconPackage;
  return <Icon className={className} />;
}

/** A small square product picture for rows: the cover photo, or the category icon on its pastel. */
export function ProductThumb({ src, category, className }: { src: string | null | undefined; category: string; className?: string }) {
  return (
    <span
      data-tone={categoryTone(category)}
      className={cn("flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-md text-2xl", src ? "isolate bg-photo ring-1 ring-inset ring-border" : "tone-fill", className)}
    >
      {src ? <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-contain p-1 mix-blend-multiply" /> : <CategoryIcon category={category} />}
    </span>
  );
}
