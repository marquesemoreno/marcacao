"use client";

import { useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { DEMO_PATH, LOGIN_PATH } from "@/lib/site-links";

/** Menu do site. Desde dez/2026 o site fala só com clínicas (SaaS B2B); o marketplace de
 * pacientes saiu do ar (ver redirects em next.config.mjs). */
const links = [
  { href: "/#produto", label: "Produto" },
  { href: "/#recepcao", label: "Recepção" },
  { href: "/#implantacao", label: "Implantação" },
  { href: "/#seguranca", label: "Segurança" },
  { href: "/#planos", label: "Planos" },
];

export function Navbar() {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 bg-white/80 dark:bg-slate-900/80 px-4 py-3 backdrop-blur-md print:hidden">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600" aria-label="Conecta Saúde — início">
          <Logo variant="full" size="md" adaptive />
        </Link>

        <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex dark:text-slate-400" aria-label="Seções do site">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="rounded transition-colors hover:text-slate-900 dark:hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          <Link href={LOGIN_PATH} className="rounded text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
            Acessar plataforma
          </Link>
          <Link
            href={DEMO_PATH}
            className="inline-flex h-10 items-center rounded-full bg-emerald-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            Solicitar demonstração
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-700 md:hidden dark:bg-slate-800 dark:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          aria-label={open ? "Fechar menu" : "Abrir menu"}
          aria-expanded={open}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {open && (
        <div className="mt-3 flex flex-col gap-1 pt-1 md:hidden">
          {links.map((l) => (
            <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="rounded-xl px-3 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
              {l.label}
            </Link>
          ))}
          <Link href={LOGIN_PATH} onClick={() => setOpen(false)} className="rounded-xl px-3 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
            Acessar plataforma
          </Link>
          <Link
            href={DEMO_PATH}
            onClick={() => setOpen(false)}
            className="mt-1 inline-flex h-11 items-center justify-center rounded-full bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Solicitar demonstração
          </Link>
        </div>
      )}
    </header>
  );
}
