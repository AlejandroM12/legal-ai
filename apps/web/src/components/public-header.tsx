import Link from "next/link";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";

export function PublicHeader() {
  return (
    <header className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-4">
      <Brand />
      <nav className="flex flex-wrap items-center gap-1" aria-label="Cuenta">
        <ThemeToggle />
        <Link href="/demo" className="btn btn-ghost">
          Demostración
        </Link>
        <Link href="/login" className="btn btn-ghost">
          Iniciar sesión
        </Link>
        <Link href="/register" className="btn btn-primary">
          Crear cuenta
        </Link>
      </nav>
    </header>
  );
}
