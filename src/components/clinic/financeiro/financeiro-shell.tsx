import { PageHeader } from "@/components/clinic/page-header";
import type { SecaoFin } from "./secoes";

/** Conteúdo de uma seção do Financeiro: título e a tela. O menu fica no trilho lateral do
 * módulo (layout de (financeiro)). */
export function FinanceiroShell({
  titulo,
  subtitulo,
  children,
}: {
  ativa?: SecaoFin | "aprovar";
  titulo: string;
  subtitulo?: string;
  contadores?: { caixa?: number; aprovar?: number };
  children: React.ReactNode;
}) {
  return (
    <div className="soft-canvas flex-1 overflow-y-auto font-sans text-slate-900 dark:text-slate-100">
      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 md:p-8">
        <PageHeader title={titulo} subtitle={subtitulo} />
        {children}
      </div>
    </div>
  );
}
