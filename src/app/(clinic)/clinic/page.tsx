import { CalendarDays, CalendarRange, Clock3, QrCode, CalendarX2 } from "lucide-react";
import { WhatsAppIcon } from "@/components/icons/whatsapp-icon";
import { getClinicOverview, listClinicAppointments } from "@/actions/clinic";
import { guideLinkId } from "@/lib/guide-link";
import { AppointmentActions } from "@/components/clinic/appointment-actions";
import { AvatarBadge } from "@/components/chat/avatar-badge";
import { buildWhatsAppLink } from "@/lib/format";
import { startOfUTCDay } from "@/lib/date";
import { PageHeader } from "@/components/clinic/page-header";
import { KpiPill } from "@/components/clinic/report-hero";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const statusBadge: Record<string, { label: string; className: string }> = {
  PENDING: { label: "Pendente", className: "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300" },
  CONFIRMED: { label: "Confirmado", className: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300" },
  COMPLETED: { label: "Realizado", className: "bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300" },
  CANCELLED: { label: "Cancelado", className: "bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300" },
  NO_SHOW: { label: "Falta", className: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
};

export default async function ClinicDashboardPage() {
  const [overview, appointments] = await Promise.all([
    getClinicOverview(),
    listClinicAppointments(),
  ]);

  const todayStart = startOfUTCDay(new Date()).toISOString();
  const todayAppointments = appointments.filter(
    (appointment) => appointment.date.toISOString() === todayStart
  );

  return (
    <div className="soft-canvas h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6 md:p-8">
        <PageHeader title="Início" />

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <KpiPill icon={CalendarDays} value={String(overview.todayCount)} label="Agendamentos hoje" />
          <KpiPill icon={CalendarRange} value={String(overview.weekCount)} label="Esta semana" />
          <KpiPill icon={Clock3} value={String(overview.pendingCount)} label="Aguardando confirmação" />
        </div>

        <div>
          <h2 className="mb-3 text-sm font-semibold text-slate-800 dark:text-slate-200">Agenda de hoje</h2>
          <div className="glass-surface overflow-hidden">
            {todayAppointments.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
                <CalendarX2 className="size-8 text-slate-400" strokeWidth={1.5} aria-hidden />
                <p className="text-sm text-slate-600 dark:text-slate-400">Nenhum agendamento para hoje.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-900/[0.07] text-xs font-medium text-slate-600 dark:border-white/[0.07] dark:text-slate-400">
                      <th className="px-5 py-3">Horário</th>
                      <th className="px-5 py-3">Paciente</th>
                      <th className="px-5 py-3">Procedimento</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
                    {todayAppointments.map((appointment) => {
                      const badge = statusBadge[appointment.status];
                      return (
                        <tr key={appointment.id} className="transition-colors hover:bg-slate-900/[0.02] dark:hover:bg-white/[0.04]">
                          <td className="whitespace-nowrap px-5 py-3.5 text-sm tabular-nums text-slate-600 dark:text-slate-400">
                            {appointment.timeSlot ?? "—"}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2.5">
                              <AvatarBadge name={appointment.patientName} size={32} />
                              <span className="whitespace-nowrap font-medium text-slate-900 dark:text-slate-100">{appointment.patientName}</span>
                            </div>
                          </td>
                          <td className="px-5 py-3.5 text-slate-600 dark:text-slate-400">
                            {appointment.clinicProcedure.procedure.name}
                          </td>
                          <td className="px-5 py-3.5">
                            <span
                              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex min-w-[19rem] flex-wrap items-center gap-1.5">
                              <AppointmentActions
                                appointmentId={appointment.id}
                                status={appointment.status}
                              />
                              <a
                                href={buildWhatsAppLink(
                                  appointment.patientPhone,
                                  `Olá ${appointment.patientName}, tudo bem? Aqui é da clínica, sobre seu agendamento de hoje.`
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Chamar no WhatsApp"
                                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
                              >
                                <WhatsAppIcon className="h-3.5 w-3.5" />
                                WhatsApp
                              </a>
                              <a
                                href={`/comprovante/${guideLinkId(appointment.id)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Ver Guia com QR Code"
                                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                              >
                                <QrCode className="h-3.5 w-3.5" />
                                Guia
                              </a>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
