import Link from "next/link";

const TABS = [
  { key: "atendimento", label: "Atendimento", href: "/clinic/relatorio", managerOnly: false },
  { key: "dinheiro", label: "Caminho do dinheiro", href: "/clinic/relatorio?aba=dinheiro", managerOnly: true },
  { key: "marcadores", label: "Marcadores", href: "/clinic/relatorio?aba=marcadores", managerOnly: false },
  { key: "faturamento", label: "Faturamento", href: "/clinic/relatorio?aba=faturamento", managerOnly: true },
  { key: "estoque", label: "Estoque", href: "/clinic/relatorio?aba=estoque", managerOnly: true },
  { key: "ocupacao", label: "Ocupação", href: "/clinic/relatorio?aba=ocupacao", managerOnly: true },
] as const;

/** Abas do Relatório. Faturamento, Estoque e Ocupação só aparecem para a gestão.
 * O financeiro (contas, caixa, fluxo, DRE, notas, fiscal, cadastros) virou módulo próprio em /clinic/financeiro. */
export function ReportTabs({ active, isManager }: { active: string; isManager: boolean }) {
  const tabs = TABS.filter((t) => isManager || !t.managerOnly);
  if (tabs.length < 2) return null;
  return (
    <nav aria-label="Abas do relatório" className="glass-surface !rounded-full flex w-fit max-w-full gap-1 overflow-x-auto p-1.5">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors duration-200 ease-out motion-reduce:transition-none ${
            t.key === active
              ? "bg-forest text-white shadow-sm dark:bg-emerald-500 dark:text-forest-900"
              : "text-slate-600 hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
