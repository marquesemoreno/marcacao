import { PageHeader } from "@/components/clinic/page-header";
import { ProspectingPanel } from "@/components/admin/prospecting-panel";

export const metadata = { title: "Prospecção" };

export default function ProspeccaoPage() {
  return (
    <div className="soft-canvas h-full overflow-y-auto text-slate-900 dark:text-slate-100">
      <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6 md:p-8">
      <PageHeader
        title="Prospecção pelo Google Maps"
        search={false}
        subtitle={
          <>
              Rode o MazyOS Scraper no seu PC (ou peça <code>/tivdc-prospecta-maps</code> no Claude Code), baixe a planilha e suba aqui. Nada é enviado daqui: você
              copia a mensagem e decide quem chamar.
          </>
        }
      />
      <ProspectingPanel />
      </div>
    </div>
  );
}
