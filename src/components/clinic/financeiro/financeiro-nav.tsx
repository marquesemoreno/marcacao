import Link from "next/link";
import {
  BookOpenCheck,
  CheckCheck,
  FileText,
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

export const FIN_BASE = "/clinic/financeiro";

export const SECOES_FIN = ["inicio", "caixa", "pagar", "conciliacao", "fluxo", "dre", "notas", "fiscal", "cadastros"] as const;
export type SecaoFin = (typeof SECOES_FIN)[number];

type Item = { key: SecaoFin | "aprovar"; label: string; icon: LucideIcon; href: string; contador?: number };

/** Menu do módulo Financeiro, agrupado como num sistema financeiro (dia a dia → caixa → relatórios → fiscal → cadastros).
 * No computador fica em coluna ao lado do conteúdo; no celular vira uma faixa rolável. */
export function FinanceiroNav({ ativa, contadores }: { ativa: SecaoFin | "aprovar"; contadores?: { caixa?: number; aprovar?: number } }) {
  const grupos: { label: string; itens: Item[] }[] = [
    {
      label: "Dia a dia",
      itens: [
        { key: "inicio", label: "Início", icon: Home, href: FIN_BASE },
        { key: "caixa", label: "Caixa de entrada", icon: Inbox, href: `${FIN_BASE}?aba=caixa`, contador: contadores?.caixa },
        { key: "pagar", label: "Contas a pagar", icon: Wallet, href: `${FIN_BASE}?aba=pagar` },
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
      itens: [{ key: "dre", label: "DRE", icon: LineChart, href: `${FIN_BASE}?aba=dre` }],
    },
    {
      label: "Fiscal",
      itens: [
        { key: "notas", label: "Notas fiscais", icon: Receipt, href: `${FIN_BASE}?aba=notas` },
        { key: "fiscal", label: "Ficha fiscal", icon: FileText, href: `${FIN_BASE}?aba=fiscal` },
      ],
    },
    {
      label: "Configurações",
      itens: [{ key: "cadastros", label: "Cadastros", icon: Settings2, href: `${FIN_BASE}?aba=cadastros` }],
    },
  ];

  const link = (it: Item, compacto: boolean) => {
    const atual = it.key === ativa;
    const Icon = it.icon;
    return (
      <Link
        key={it.key}
        href={it.href}
        aria-current={atual ? "page" : undefined}
        className={`flex items-center gap-2.5 whitespace-nowrap rounded-xl text-sm font-medium transition-colors ${compacto ? "px-3.5 py-2" : "px-3 py-2"} ${
          atual
            ? "bg-slate-900 text-white shadow-sm dark:bg-white dark:text-slate-900"
            : "text-slate-600 hover:bg-white/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
        }`}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden />
        <span className="flex-1">{it.label}</span>
        {!!it.contador && (
          <span
            className={`rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums ${atual ? "bg-white/20 text-white dark:bg-slate-900/10 dark:text-slate-900" : "bg-emerald-600 text-white"}`}
            aria-label={`${it.contador} pendentes`}
          >
            {it.contador}
          </span>
        )}
      </Link>
    );
  };

  return (
    <>
      {/* Celular e tablet: faixa rolável */}
      <nav aria-label="Seções do financeiro" className="glass-surface !rounded-full flex max-w-full gap-1 overflow-x-auto p-1.5 lg:hidden">
        {grupos.flatMap((g) => g.itens).map((it) => link(it, true))}
      </nav>
      {/* Computador: coluna agrupada */}
      <nav aria-label="Seções do financeiro" className="glass-surface sticky top-6 hidden w-60 shrink-0 space-y-4 self-start p-3 lg:block">
        <p className="flex items-center gap-2 px-3 pt-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <BookOpenCheck className="h-3.5 w-3.5" aria-hidden /> Financeiro
        </p>
        {grupos.map((g) => (
          <div key={g.label} className="space-y-0.5">
            <p className="px-3 pb-1 text-xs font-medium text-slate-500 dark:text-slate-400">{g.label}</p>
            {g.itens.map((it) => link(it, false))}
          </div>
        ))}
      </nav>
    </>
  );
}
