import { listPreviewSites } from "@/actions/preview-sites";
import { SitesManager } from "@/components/admin/sites-manager";

export const metadata = { title: "Sites" };
export const dynamic = "force-dynamic";

export default async function SitesPage() {
  const sites = await listPreviewSites();
  return (
    <div className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">Sites de prévia</h1>
        <p className="text-sm text-slate-500">
          Site de uma página para mostrar ao lead. Abre em <code>/previa/nome</code>, fora do Google e com selo de prévia. Só publique com o nome e as fotos da
          empresa depois que ela aceitar.
        </p>
      </div>
      <SitesManager sites={sites.map((s) => ({ ...s, updatedAt: s.updatedAt.toISOString() }))} />
    </div>
  );
}
