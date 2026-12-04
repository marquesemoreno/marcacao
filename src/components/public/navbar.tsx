"use client";

import { useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { DEMO_PATH, LOGIN_PATH } from "@/lib/site-links";

/** Menu do site. Desde dez/2026 o site fala só com clínicas (SaaS B2B); o marketplace de
 * pacientes saiu do ar (ver redirects em next.config.mjs). */
const links = [
  { href: "/#atendimento", label: "Atendimento" },
  { href: "/#recepcao", label: "Recepção" },
  { href: "/#ia", label: "IA e marketing" },
  { href: "/#financeiro", label: "Financeiro" },
  { href: "/#seguranca", label: "Segurança" },
];

export function Navbar() {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 px-4 py-3 backdrop-blur-md print:hidden">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2" aria-label="Conecta Saúde — início">
          <Logo variant="full" size="md" />
        </Link>

        <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex" aria-label="Seções do site">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="transition-colors hover:text-slate-900">
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          <Link href={LOGIN_PATH} className="text-sm font-medium text-slate-600 transition-colors hover:text-slate-900">
            Acessar plataforma
          </Link>
          <Link
            href={DEMO_PATH}
            className="inline-flex h-10 items-center rounded-full bg-emerald-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
          >
            Solicitar demonstração
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700 md:hidden"
          aria-label={open ? "Fechar menu" : "Abrir menu"}
          aria-expanded={open}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {open && (
        <div className="mt-3 flex flex-col gap-1 border-t border-slate-200 pt-3 md:hidden">
          {links.map((l) => (
            <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="rounded-xl px-3 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100">
              {l.label}
            </Link>
          ))}
          <Link href={LOGIN_PATH} onClick={() => setOpen(false)} className="rounded-xl px-3 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100">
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
