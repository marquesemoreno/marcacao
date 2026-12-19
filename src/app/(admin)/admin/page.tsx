import Link from "next/link";
import { Building2, CalendarCheck, CalendarX2, Plus, Target, Users } from "lucide-react";
import { getKpis, listClinics } from "@/actions/admin";
import { PageHeader } from "@/components/clinic/page-header";
import { KpiPill } from "@/components/clinic/report-hero";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const secondaryLink =
  "inline-flex h-9 items-center rounded-full bg-white px-4 text-sm font-medium text-slate-700 shadow-xs ring-1 ring-slate-900/5 hover:bg-slate-50 dark:bg-white/[0.08] dark:text-slate-200 dark:ring-white/10 dark:hover:bg-white/[0.14]";

export default async function AdminDashboardPage() {
  const [kpis, clinics] = await Promise.all([getKpis(), listClinics()]);
  const activeClinics = clinics.filter((clinic) => clinic.active).length;

  const maxProcedureCount = Math.max(...kpis.topProcedures.map((p) => p.count), 1);

  return (
    <div className="soft-canvas h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6 md:p-8">
        <PageHeader
          title="Início"
          subtitle="Clínicas, agendamentos e marcadores da plataforma"
          search={false}
          actions={
            <>
              <Link href="/admin/leads" className={secondaryLink}>
                Leads B2B
              </Link>
              <Link href="/admin/afiliados" className={secondaryLink}>
                Marcadores
              </Link>
              <Link href="/admin/inbox" className={secondaryLink}>
                Abrir chat
              </Link>
              <Link
                href="/admin/clinicas"
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <Plus className="size-4" aria-hidden />
                Nova clínica
              </Link>
            </>
          }
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiPill icon={Building2} value={String(activeClinics)} label="Clínicas ativas" hint={`${clinics.length} cadastradas`} />
          <KpiPill icon={CalendarCheck} value={String(kpis.totalOrders)} label="Agendamentos" hint="Consultas e exames pedidos" />
          <KpiPill
            icon={Target}
            value={`${kpis.conversionRate.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`}
            label="Taxa de conversão"
            hint="Confirmados ÷ pedidos"
          />
          <KpiPill icon={Users} value={String(kpis.totalAffiliates)} label="Marcadores" hint="Quem indica pacientes" />
        </div>

        <section className="glass-surface p-5">
          <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Procedimentos mais agendados</h2>
          {kpis.topProcedures.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
              <CalendarX2 className="size-8 text-slate-400" strokeWidth={1.5} aria-hidden />
              <p className="text-sm text-slate-600 dark:text-slate-400">Nenhum agendamento registrado ainda.</p>
            </div>
          ) : (
            <ol className="mt-2 divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
              {kpis.topProcedures.map((procedure, index) => (
                <li key={`${index}-${procedure.name}`} className="flex items-center gap-4 py-3">
                  <span className="w-5 shrink-0 text-right text-sm tabular-nums text-slate-500">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {procedure.name} <span className="text-xs font-normal text-slate-500">{procedure.specialty}</span>
                    </p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10" aria-hidden>
                      <div
                        className="h-full rounded-full bg-emerald-600"
                        style={{ width: `${Math.round((procedure.count / maxProcedureCount) * 100)}%` }}
                      />
                    </div>
                  </div>
                  <p className="shrink-0 text-right">
                    <span className="block text-lg font-semibold leading-tight tabular-nums">{procedure.count}</span>
                    <span className="text-xs text-slate-500">{procedure.count === 1 ? "pedido" : "pedidos"}</span>
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
