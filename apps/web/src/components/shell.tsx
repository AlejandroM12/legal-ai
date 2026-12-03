"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { api, clearToken, getToken } from "@/lib/api";

const links = [
  { href: "/workspace", label: "Espacio" },
  { href: "/documents", label: "Documentos" },
  { href: "/settings", label: "Configuración" },
];

/** Puerta de sesión y barra superior de las pantallas autenticadas. */
export function Shell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [email, setEmail] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    api<{ email: string }>("/auth/me")
      .then((user) => {
        setEmail(user.email);
        setReady(true);
      })
      .catch(() => {
        clearToken();
        router.replace("/login");
      });
  }, [router]);

  if (!ready) return <div className="app" aria-busy="true" />;

  return (
    <div className="app">
      <header className="topbar">
        <Brand href="/workspace" />
        <nav className="ml-1 flex min-w-0 items-center gap-0.5 overflow-x-auto text-sm sm:ml-2 sm:gap-1" aria-label="Principal">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={pathname.startsWith(link.href) ? "page" : undefined}
              className={pathname.startsWith(link.href) ? "nav-link nav-link-active" : "nav-link"}
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <span className="muted hidden max-w-48 truncate px-2 text-sm sm:inline" title={email}>
            {email}
          </span>
          <ThemeToggle />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              clearToken();
              router.push("/");
            }}
          >
            Salir
          </button>
        </div>
      </header>
      {children}
    </div>
  );
}
