import { ProspectingPanel } from "@/components/admin/prospecting-panel";

export const metadata = { title: "Prospecção" };

export default function ProspeccaoPage() {
  return (
    <div className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">Prospecção pelo Google Maps</h1>
        <p className="text-sm text-slate-500">
          Rode o MazyOS Scraper no seu PC (ou peça <code>/tivdc-prospecta-maps</code> no Claude Code), baixe a planilha e suba aqui. Nada é enviado daqui: você
          copia a mensagem e decide quem chamar.
        </p>
      </div>
      <ProspectingPanel />
    </div>
  );
}
