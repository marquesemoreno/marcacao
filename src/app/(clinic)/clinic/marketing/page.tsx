import { PageHeader } from "@/components/clinic/page-header";
import { MarketingAssistant } from "@/components/clinic/marketing-assistant";
import { Suspense } from "react";
import { requireClinicManager, requireClinicPermission } from "@/lib/session";
import { AdAccountsCard } from "@/components/clinic/ad-accounts-card";
import { getAdAccountsView } from "@/actions/ad-accounts";
import { GooglePresenceCard } from "@/components/clinic/google-presence-card";
import { getGooglePresenceSetup } from "@/actions/google-presence";

export const metadata = { title: "Assistente de Marketing" };
export const dynamic = "force-dynamic";

export default async function MarketingPage() {
  const allowed = await requireClinicPermission("relatorios").then(() => true, () => false);
  const presence = allowed ? await getGooglePresenceSetup() : null;
  // Contas de anúncio: só a gestão conecta e vê (tokens e investimento).
  const manager = allowed && (await requireClinicManager().then(() => true, () => false));
  const adAccounts = manager ? await getAdAccountsView() : null;
  return (
    <div className="soft-canvas h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl space-y-4 p-4 sm:p-6 md:p-8">
        <PageHeader
          title="Assistente de Marketing"
          subtitle="Campanhas de Google Ads e Meta Ads com os dados da clínica, dentro das regras de publicidade médica"
        />
        {allowed ? (
          <>
            {presence && <GooglePresenceCard setup={presence} />}
            {adAccounts && (
              <Suspense>
                <AdAccountsCard view={adAccounts} />
              </Suspense>
            )}
            <MarketingAssistant />
          </>
        ) : (
          <p className="glass-surface p-6 text-sm text-slate-600 dark:text-slate-400">
            Esta tela é da gestão e do marketing da clínica.
          </p>
        )}
      </div>
    </div>
  );
}
