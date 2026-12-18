import { PageHeader } from "@/components/clinic/page-header";
import { ManagerOnly, currentUserIsManager } from "@/components/clinic/manager-only";
import { ConnectionsList } from "@/components/clinic/connections-list";
import { getConnections, getTrackingHealth } from "@/actions/connections";
import { TrackingHealthList } from "@/components/clinic/tracking-health-list";

export const metadata = { title: "Conexões" };
export const dynamic = "force-dynamic";

/** Configurações › Conexões: a situação de cada serviço ligado à clínica, numa tela só. */
export default async function ClinicConnectionsPage() {
  if (!(await currentUserIsManager())) return <ManagerOnly />;
  const [cards, tracking] = await Promise.all([getConnections(), getTrackingHealth()]);
  return (
    <div className="soft-canvas h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl space-y-6 p-4 sm:p-6 md:p-8">
        <PageHeader title="Conexões" subtitle="Se cada serviço ligado à clínica está funcionando" />
        <ConnectionsList cards={cards} />
        <TrackingHealthList items={tracking} />
      </div>
    </div>
  );
}
