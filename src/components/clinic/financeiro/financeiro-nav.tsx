"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Calculator,
  BookOpenCheck,
  CheckCheck,
  FileText,
  GitCompareArrows,
  HandCoins,
  Hourglass,
  Home,
  Inbox,
  Landmark,
  LineChart,
  Receipt,
  Scale,
  Settings2,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { FIN_BASE, SECOES_FIN, type SecaoFin } from "./secoes";

export { FIN_BASE, SECOES_FIN, type SecaoFin };

type Item = { key: SecaoFin | "aprovar"; label: string; icon: LucideIcon; href: string; contador?: number };
export type ContadoresFin = { caixa?: number; aprovar?: number };

function grupos(contadores?: ContadoresFin): { label: string; itens: Item[] }[] {
  return [
    {
      label: "Dia a dia",
      itens: [
        { key: "inicio", label: "Início", icon: Home, href: FIN_BASE },
        { key: "caixa", label: "Caixa de entrada", icon: Inbox, href: `${FIN_BASE}?aba=caixa`, contador: contadores?.caixa },
        { key: "pagar", label: "Contas a pagar", icon: Wallet, href: `${FIN_BASE}?aba=pagar` },
        { key: "receber", label: "Contas a receber", icon: HandCoins, href: `${FIN_BASE}?aba=receber` },
        { key: "aprovar", label: "Aprovar pagamentos", icon: CheckCheck, href: `${FIN_BASE}/aprovar`, contador: contadores?.aprovar },
      ],
    },
    {
      label: "Gestão de caixa",
      itens: [
        { key: "conciliacao", label: "Conciliação", icon: Scale, href: `${FIN_BASE}?aba=conciliacao` },
        { key: "fluxo", label: "Fluxo de caixa", icon: Landmark, href: `${FIN_BASE}?aba=fluxo` },
      ],
    },
    {
      label: "Relatórios",
      itens: [
        { key: "dre", label: "DRE", icon: LineChart, href: `${FIN_BASE}?aba=dre` },
        { key: "cruzamento", label: "Cruzamento", icon: GitCompareArrows, href: `${FIN_BASE}?aba=cruzamento` },
        { key: "convenios", label: "Convênios", icon: Hourglass, href: `${FIN_BASE}?aba=convenios` },
        { key: "precificacao", label: "Precificação", icon: Calculator, href: `${FIN_BASE}?aba=precificacao` },
        { key: "balanco", label: "Balanço", icon: BookOpenCheck, href: `${FIN_BASE}?aba=balanco` },
      ],
    },
    {
      label: "Fiscal",
      itens: [
        { key: "notas", label: "Notas fiscais", icon: Receipt, href: `${FIN_BASE}?aba=notas` },
        { key: "fiscal", label: "Ficha fiscal", icon: FileText, href: `${FIN_BASE}?aba=fiscal` },
      ],
    },
    { label: "Configurações", itens: [{ key: "cadastros", label: "Cadastros", icon: Settings2, href: `${FIN_BASE}?aba=cadastros` }] },
  ];
}

/** Seção aberta pela URL: /clinic/financeiro/aprovar ou ?aba=… (sem aba = Início). */
function useSecaoAtiva(): SecaoFin | "aprovar" {
  const pathname = usePathname();
  const aba = useSearchParams().get("aba") ?? "";
  if (pathname?.startsWith(`${FIN_BASE}/aprovar`)) return "aprovar";
  if (aba === "financeiro") return "fluxo";
  return (SECOES_FIN as readonly string[]).includes(aba) ? (aba as SecaoFin) : "inicio";
}

/** Menu do módulo Financeiro, no mesmo trilho escuro do painel (ver ClinicNav). */
export function FinanceiroNav({ contadores, collapsed = false, orientation = "vertical" }: { contadores?: ContadoresFin; collapsed?: boolean; orientation?: "vertical" | "horizontal" }) {
  const ativa = useSecaoAtiva();
  const horizontal = orientation === "horizontal";
  const gs = grupos(contadores);

  const item = (it: Item) => {
    const atual = it.key === ativa;
    const Icon = it.icon;
    const n = it.contador ?? 0;
    const link = (
      <Link
        prefetch={false}
        key={it.key}
        href={it.href}
        aria-current={atual ? "page" : undefined}
        aria-label={n > 0 ? `${it.label} (${n} pendentes)` : collapsed ? it.label : undefined}
        className={`group relative flex shrink-0 items-center gap-2.5 rounded-lg text-sm font-semibold transition-colors duration-150 ${
          collapsed ? "justify-center px-2 py-2" : horizontal ? "min-h-11 whitespace-nowrap px-3.5 py-2" : "px-3 py-2.5"
        } ${atual ? "rail-item-active" : "text-emerald-50/85 hover:bg-white/10 hover:text-white"}`}
      >
        <Icon className={`h-4 w-4 shrink-0 ${atual ? "text-white" : "text-emerald-100/65 group-hover:text-white"}`} aria-hidden />
        {!collapsed && <span className={horizontal ? "" : "flex-1 truncate"}>{it.label}</span>}
        {n > 0 &&
          (collapsed ? (
            <span className="absolute right-1 top-1 h-5 min-w-5 rounded-md bg-emerald-500 px-1 text-center text-xs font-bold leading-5 tabular-nums text-white">{n > 99 ? "99+" : n}</span>
          ) : (
            <span className="h-5 min-w-5 rounded-full bg-emerald-500 px-1.5 text-center text-xs font-bold leading-5 text-white">{n > 99 ? "99+" : n}</span>
          ))}
      </Link>
    );
    if (!collapsed) return link;
    return (
      <Tooltip key={it.key}>
        <TooltipTrigger render={link} />
        <TooltipContent side="right">
          {it.label}
          {n > 0 ? ` · ${n} pendentes` : ""}
        </TooltipContent>
      </Tooltip>
    );
  };

  if (horizontal)
    return (
      <nav className="rail-h no-scrollbar flex items-center gap-1 overflow-x-auto px-2 py-2" aria-label="Seções do financeiro">
        {gs.flatMap((g) => g.itens).map(item)}
      </nav>
    );

  return (
    <nav className={`flex flex-col px-2.5 ${collapsed ? "gap-1.5 py-2" : "gap-3 py-3"}`} aria-label="Seções do financeiro">
      {gs.map((g, i) => (
        <div key={g.label} role="group" aria-label={g.label} className="flex flex-col gap-0.5">
          {collapsed ? i > 0 && <div className="mx-2 mb-1 border-t border-white/10" aria-hidden="true" /> : <p className="px-3 pb-1 text-xs font-medium text-emerald-100/65">{g.label}</p>}
          {g.itens.map(item)}
        </div>
      ))}
    </nav>
  );
}
