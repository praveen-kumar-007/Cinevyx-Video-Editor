import logoUrl from '../assets/logo.png';

/** The Cinevyx mark, cut from the brand logo (branding/logo.png) by scripts/gen-icons.mjs. */
export function Logo({ size = 32 }: { size?: number }) {
  return <img src={logoUrl} width={size} height={size} alt="Cinevyx" draggable={false} className="shrink-0 rounded-lg border border-line" />;
}
