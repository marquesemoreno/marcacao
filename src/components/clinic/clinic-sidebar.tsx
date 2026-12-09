"use client";

import type { ClinicRole } from "@/lib/clinic-permissions";

import { useEffect, useState } from "react";
import { ChevronsLeft, ChevronsRight, Search } from "lucide-react";
import { openGlobalSearch } from "@/components/clinic/global-search";
import { UserMenu } from "@/components/clinic/user-menu";
import { Logo } from "@/components/brand/logo";
import { ClinicNav } from "@/components/clinic/clinic-nav";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";

const STORAGE_KEY = "clinic-sidebar-collapsed";

/** Iniciais do nome pro avatar mini (ex: "Lidiane Souza" -> "LS") — mesma lógica
 * simples usada em avatares de usuário no resto do app, sem precisar de imagem. */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function ClinicSidebar({
  tradeName,
  userName,
  isExclusive,
  role = "GESTAO",
}: {
  tradeName: string;
  userName: string | null | undefined;
  isExclusive: boolean;
  role?: ClinicRole;
}) {
  // Recolhida por padrão (libera espaço pra fila/chat) — só fica expandida se o
  // usuário já tiver escolhido isso explicitamente antes (localStorage === "0").
  const [isCollapsed, setIsCollapsed] = useState(true);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setIsCollapsed(localStorage.getItem(STORAGE_KEY) !== "0");
    setHydrated(true);
  }, []);

  function toggleCollapsed() {
    setIsCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      return next;
    });
  }

  return (
    <aside
      className={`forest-rail hidden md:flex shrink-0 flex-col md:my-3 md:ml-3 rounded-[1.5rem] shadow-lg shadow-forest/15 transition-[width] duration-200 ease-out motion-reduce:transition-none overflow-hidden ${
        isCollapsed ? "w-16" : "w-60"
      } ${hydrated ? "" : "invisible"}`}
    >
      <div className={`flex items-center gap-2 pt-5 pb-4 border-b border-white/10 ${isCollapsed ? "justify-center px-2" : "px-4"}`}>
        <Logo variant={isCollapsed ? "icon-only" : "white"} size="sm" />
      </div>

      {isCollapsed ? (
        <Tooltip>
          <TooltipTrigger className="mx-auto mt-3 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-emerald-500/10 border border-emerald-500/20 text-xs font-extrabold text-emerald-300 font-mono">
            {initials(tradeName)}
          </TooltipTrigger>
          <TooltipContent side="right">{tradeName}</TooltipContent>
        </Tooltip>
      ) : (
        <div className="mx-4 mt-3">
          <span className="truncate block text-xs font-extrabold text-emerald-50">{tradeName}</span>
        </div>
      )}

      {/* N3: busca global (paciente, telefone, conversa) — atalho "/" em qualquer tela. */}
      <div className={isCollapsed ? "px-2 mt-3" : "px-3 mt-3"}>
        <button
          type="button"
          onClick={openGlobalSearch}
          aria-label="Buscar paciente, telefone ou conversa (atalho /)"
          title="Buscar (atalho /)"
          className={`flex w-full items-center gap-2 rounded-lg border border-white/15 bg-white/[0.06] text-sm text-emerald-50/85 hover:bg-white/10 hover:text-white ${
            isCollapsed ? "justify-center h-9" : "h-9 px-3"
          }`}
        >
          <Search className="h-4 w-4 shrink-0" />
          {!isCollapsed && (
            <>
              <span className="flex-1 text-left">Buscar</span>
              <kbd className="rounded border border-white/20 px-1.5 text-xs text-emerald-100/65">/</kbd>
            </>
          )}
        </button>
      </div>

      {/* Em tela baixa o menu ainda rola: barra fina e discreta, em vez da barra padrão do
          navegador ocupando um quarto dos 64 px do menu recolhido. */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden mt-1 [scrollbar-width:thin] [scrollbar-color:rgb(255_255_255/0.2)_transparent]">
        <ClinicNav exclusiveWhatsapp={isExclusive} collapsed={isCollapsed} role={role} />
      </div>

      <div className="border-t border-white/10 px-3 py-3 space-y-2">
        {/* P2: tema, sugestão/bug e Sair (com confirmação) ficam no menu do usuário. */}
        <UserMenu userName={userName} subtitle={`Equipe · ${tradeName}`} compact={isCollapsed} />
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={isCollapsed ? "Expandir menu" : "Recolher menu"}
          title={isCollapsed ? "Expandir menu" : "Recolher menu"}
          className={`flex items-center gap-2 w-full rounded-lg px-2 py-1.5 text-emerald-100/65 hover:bg-white/10 hover:text-white transition-colors ${
            isCollapsed ? "justify-center" : "justify-start"
          }`}
        >
          {isCollapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
          {!isCollapsed && <span className="text-xs font-semibold">Recolher menu</span>}
        </button>
      </div>
    </aside>
  );
}
