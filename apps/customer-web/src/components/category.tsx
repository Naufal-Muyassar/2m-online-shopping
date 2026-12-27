import type { ComponentType, SVGProps } from "react";
import { categoryTone } from "@2m/promo";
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

export { categoryTone };

const ICONS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  beras: IconRice,
  bumbu: IconSpice,
  kaleng: IconCan,
  mie: IconNoodle,
  minuman: IconDrink,
  minyak: IconOil,
  "rumah tangga": IconHousehold,
  sayur: IconLeaf,
  snack: IconSnack,
  telur: IconEgg,
  tepung: IconFlour,
};

export function CategoryIcon({ category, className }: { category: string; className?: string }) {
  const Icon = ICONS[category.toLowerCase()] ?? IconPackage;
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
