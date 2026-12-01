import { PageHeader } from "@/components/clinic/page-header";
import { FinanceiroNav, type SecaoFin } from "./financeiro-nav";

/** Moldura do módulo Financeiro: fundo do painel, título, menu de seções à esquerda (no computador) e o conteúdo. */
export function FinanceiroShell({
  ativa,
  titulo,
  subtitulo,
  contadores,
  children,
}: {
  ativa: SecaoFin | "aprovar";
  titulo: string;
  subtitulo?: string;
  contadores?: { caixa?: number; aprovar?: number };
  children: React.ReactNode;
}) {
  return (
    <div className="soft-canvas flex-1 overflow-y-auto font-sans text-slate-900 dark:text-slate-100">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 md:p-8 lg:flex-row">
        <FinanceiroNav ativa={ativa} contadores={contadores} />
        <div className="min-w-0 flex-1 space-y-6">
          <PageHeader title={titulo} subtitle={subtitulo} />
          {children}
        </div>
      </div>
    </div>
  );
}
