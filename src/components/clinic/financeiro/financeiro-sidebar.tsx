"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { ArrowLeft, ChevronsLeft, ChevronsRight, Wallet } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { UserMenu } from "@/components/clinic/user-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { FinanceiroNav, type ContadoresFin } from "./financeiro-nav";

const STORAGE_KEY = "financeiro-sidebar-collapsed";

/** Trilho lateral do módulo Financeiro: o mesmo do painel (escuro, recolhível), com as seções do
 * financeiro no lugar do menu da clínica e a volta ao painel no topo. Começa aberto. */
export function FinanceiroSidebar({ tradeName, userName, contadores }: { tradeName: string; userName: string | null | undefined; contadores?: ContadoresFin }) {
  const [recolhido, setRecolhido] = useState(false);
  const [pronto, setPronto] = useState(false);

  useEffect(() => {
    setRecolhido(localStorage.getItem(STORAGE_KEY) === "1");
    setPronto(true);
  }, []);

  const alternar = () =>
    setRecolhido((r) => {
      localStorage.setItem(STORAGE_KEY, r ? "0" : "1");
      return !r;
    });

  const voltar = (
    <Link
      href="/clinic"
      prefetch={false}
      aria-label={recolhido ? "Voltar ao painel da clínica" : undefined}
      className={`flex items-center gap-2 rounded-lg text-sm font-medium text-emerald-50/85 hover:bg-white/10 hover:text-white ${recolhido ? "justify-center py-2" : "px-3 py-2"}`}
    >
      <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
      {!recolhido && <span>Voltar ao painel</span>}
    </Link>
  );

  return (
    <aside
      className={`forest-rail hidden shrink-0 flex-col overflow-hidden rounded-[1.5rem] shadow-lg shadow-forest/15 transition-[width] duration-200 ease-out motion-reduce:transition-none md:my-3 md:ml-3 md:flex ${recolhido ? "w-16" : "w-64"} ${pronto ? "" : "invisible"}`}
    >
      <div className={`flex items-center gap-2 border-b border-white/10 pb-4 pt-5 ${recolhido ? "justify-center px-2" : "px-4"}`}>
        <Logo variant={recolhido ? "icon-only" : "white"} size="sm" />
      </div>

      <div className={recolhido ? "mt-3 flex justify-center" : "mx-4 mt-3"}>
        {recolhido ? (
          <Tooltip>
            <TooltipTrigger className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-300">
              <Wallet className="h-4 w-4" aria-hidden />
            </TooltipTrigger>
            <TooltipContent side="right">Financeiro · {tradeName}</TooltipContent>
          </Tooltip>
        ) : (
          <>
            <span className="flex items-center gap-2 text-sm font-extrabold text-white">
              <Wallet className="h-4 w-4 text-emerald-400" aria-hidden /> Financeiro
            </span>
            <span className="mt-0.5 block truncate text-xs text-emerald-100/65">{tradeName}</span>
          </>
        )}
      </div>

      <div className="mt-3 px-2.5">
        {recolhido ? (
          <Tooltip>
            <TooltipTrigger render={voltar} />
            <TooltipContent side="right">Voltar ao painel</TooltipContent>
          </Tooltip>
        ) : (
          voltar
        )}
      </div>

      <div className="mt-1 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-color:rgb(255_255_255/0.2)_transparent] [scrollbar-width:thin]">
        <Suspense>
          <FinanceiroNav contadores={contadores} collapsed={recolhido} />
        </Suspense>
      </div>

      <div className="space-y-2 border-t border-white/10 px-3 py-3">
        <UserMenu userName={userName} subtitle={`Equipe · ${tradeName}`} compact={recolhido} />
        <button
          type="button"
          onClick={alternar}
          aria-label={recolhido ? "Expandir menu" : "Recolher menu"}
          title={recolhido ? "Expandir menu" : "Recolher menu"}
          className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-emerald-100/65 transition-colors hover:bg-white/10 hover:text-white ${recolhido ? "justify-center" : "justify-start"}`}
        >
          {recolhido ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
          {!recolhido && <span className="text-xs font-semibold">Recolher menu</span>}
        </button>
      </div>
    </aside>
  );
}
