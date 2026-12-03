import Link from "next/link";

/** Una página con una línea subrayada: lo que hace el producto, citar el renglón exacto. */
export function BrandMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="6" fill="var(--ink)" />
      <path d="M9 5h10l5 5v17H9z" fill="var(--bg)" />
      <path d="M19 5v5h5z" fill="var(--line)" />
      <rect x="12" y="13" width="9" height="2.4" fill="var(--accent)" />
      <rect x="12" y="18" width="9" height="1.6" fill="var(--muted)" />
      <rect x="12" y="22" width="6" height="1.6" fill="var(--muted)" />
    </svg>
  );
}

export function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2" aria-label="LegalAI, inicio">
      <BrandMark />
      <span className="font-serif text-lg leading-none">LegalAI</span>
    </Link>
  );
}
