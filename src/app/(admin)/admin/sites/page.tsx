import { listPreviewSites } from "@/actions/preview-sites";
import { PageHeader } from "@/components/clinic/page-header";
import { SitesManager } from "@/components/admin/sites-manager";

export const metadata = { title: "Sites" };
export const dynamic = "force-dynamic";

export default async function SitesPage() {
  const sites = await listPreviewSites();
  return (
    <div className="soft-canvas h-full overflow-y-auto text-slate-900 dark:text-slate-100">
      <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6 md:p-8">
      <PageHeader
        title="Sites de prévia"
        search={false}
        subtitle={
          <>
              Site de uma página para mostrar ao lead. Abre em <code>/previa/nome</code>, fora do Google e com selo de prévia. Só publique com o nome e as fotos da
              empresa depois que ela aceitar.
          </>
        }
      />
      <SitesManager sites={sites.map((s) => ({ ...s, updatedAt: s.updatedAt.toISOString() }))} />
      </div>
    </div>
  );
}
