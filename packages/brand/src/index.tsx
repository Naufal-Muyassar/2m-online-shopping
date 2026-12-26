import { useId, type ReactNode } from "react";
import { GLYPH_2M, MARK_MARKUP, logoMarkup, wordMarkup, type BrandApp } from "./logo";
import "./brand.css";

export type { BrandApp } from "./logo";

const LOGO_NAMES: Record<BrandApp, string> = { sembako: "2M Sembako", kurir: "2M Kurir", admin: "2M Admin" };

/** The whole sign, as the POS shows it. From about 56px up; below that the word is unreadable, use `LogoMark`. */
export function Logo({ app = "sembako", className }: { app?: BrandApp; className?: string }) {
  // The markup is a constant from logo.ts, never data.
  return (
    <svg viewBox="0 0 1000 1000" role="img" aria-label={`Logo ${LOGO_NAMES[app]}`} className={className} dangerouslySetInnerHTML={{ __html: logoMarkup(app) }} />
  );
}

/** The small sign for headers and lockups. Decorative: the name always stands beside it as text. */
export function LogoMark({ className }: { className?: string }) {
  return <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" className={className} dangerouslySetInnerHTML={{ __html: MARK_MARKUP }} />;
}

/** Mark, name and one quiet line, as in the POS sidebar. */
export function BrandLockup({ name = "2M Sembako", hint, className = "" }: { name?: string; hint?: string; className?: string }) {
  return (
    <div className={`brand-lockup ${className}`}>
      <LogoMark className="brand-lockup-mark" />
      <span className="brand-lockup-text">
        <b>{name}</b>
        {hint && <small>{hint}</small>}
      </span>
    </div>
  );
}

/** A panel built like the shop sign: the white band with four red squares over the blue field. One per screen. */
export function SignPanel({
  as: Tag = "section",
  children,
  className = "",
  ...rest
}: {
  as?: "section" | "aside" | "div";
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <Tag className={`sign ${className}`} {...rest}>
      <span className="sign-band" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      {children}
    </Tag>
  );
}

/** "2.M" on its own, in the current text colour, for a sign panel. */
export function Glyph2M({ className }: { className?: string }) {
  return (
    <svg viewBox="149 337 716 292" aria-hidden="true" focusable="false" className={className}>
      <path fill="currentColor" fillRule="evenodd" d={GLYPH_2M} />
    </svg>
  );
}

/** The sign's lower white band with the app's word, for a full-height sign panel. */
export function SignFoot({ app }: { app: BrandApp }) {
  const word = wordMarkup(app);
  return (
    <span className="sign-foot" aria-hidden="true">
      <svg viewBox={`0 -3 ${word.width} 104`} fill="currentColor" focusable="false" dangerouslySetInnerHTML={{ __html: word.svg }} />
    </span>
  );
}

/** The 2M loader, shared with the POS: the sign's four red squares light up in turn. */
export function BrandLoader({ label }: { label?: string }) {
  const id = useId();
  return (
    <div role="status" aria-labelledby={id} className="brand-loader">
      <span aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      <p id={id} className={label ? undefined : "brand-sr"}>
        {label ?? "Memuat"}
      </p>
    </div>
  );
}
