import type { AppointmentStatus } from "@prisma/client";
import { CalendarDays, CheckCircle2, Clock, RefreshCw, Send } from "lucide-react";
import { PageHeader } from "@/components/clinic/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { StatusFilter } from "@/components/clinic/status-filter";
import { AppointmentActions } from "@/components/clinic/appointment-actions";
import { BatchReminderButton } from "@/components/clinic/batch-reminder-button";
import { DoctorNameCell } from "@/components/clinic/doctor-name-cell";
import { listClinicAppointments } from "@/actions/clinic";
import { appointmentStatusLabels, appointmentStatusVariant, formatDate } from "@/lib/format";

export const metadata = { title: "Agendamentos" };

export const dynamic = "force-dynamic";
export const revalidate = 0;

type AgendamentosPageProps = {
  searchParams: Promise<{ status?: string }>;
};

const reminderBadges = {
  SENT: { icon: Send, label: "Enviado", className: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200" },
  CONFIRMED: { icon: CheckCircle2, label: "Confirmado", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
  RESCHEDULE_REQUESTED: { icon: RefreshCw, label: "Quer remarcar", className: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200" },
};
const reminderPending = { icon: Clock, label: "Não enviado", className: "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200" };

function ReminderBadge({ status }: { status?: string | null }) {
  const { icon: Icon, label, className } = reminderBadges[status as keyof typeof reminderBadges] ?? reminderPending;
  return (
    <Badge className={className}>
      <Icon aria-hidden /> {label}
    </Badge>
  );
}

export default async function ClinicAppointmentsPage({ searchParams }: AgendamentosPageProps) {
  const params = await searchParams;
  const status = params.status as AppointmentStatus | undefined;
  const appointments = await listClinicAppointments({ status });

  return (
    <div className="soft-canvas h-full overflow-y-auto text-slate-900 dark:text-slate-100">
      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6 md:p-8">
        <PageHeader
          title="Agendamentos"
          subtitle={`${appointments.length} ${appointments.length === 1 ? "agendamento" : "agendamentos"} na lista`}
          actions={<BatchReminderButton />}
        />

        <StatusFilter basePath="/clinic/agendamentos" />

        {appointments.length === 0 ? (
          <div className="glass-surface flex flex-col items-center gap-2 p-8 text-center">
            <CalendarDays className="size-6 text-slate-400" aria-hidden />
            <p className="text-sm text-slate-600 dark:text-slate-400">Nenhum agendamento encontrado.</p>
          </div>
        ) : (
          <div className="glass-surface overflow-hidden px-2 py-1">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Quando</TableHead>
                  <TableHead>Paciente</TableHead>
                  <TableHead>Procedimento e médico</TableHead>
                  <TableHead>Consulta</TableHead>
                  <TableHead>Lembrete</TableHead>
                  <TableHead>Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {appointments.map((appointment) => (
                  <TableRow key={appointment.id}>
                    <TableCell className="min-w-28 whitespace-normal tabular-nums">
                      <p className="font-medium">{formatDate(appointment.date)}</p>
                      <p className="text-xs text-slate-600 dark:text-slate-400">{appointment.timeSlot ?? "—"}</p>
                    </TableCell>
                    <TableCell className="min-w-36 whitespace-normal">
                      <p className="font-medium">{appointment.patientName}</p>
                      <p className="whitespace-nowrap text-xs tabular-nums text-slate-600 dark:text-slate-400">{appointment.patientPhone}</p>
                    </TableCell>
                    <TableCell className="min-w-40 whitespace-normal">
                      <p>{appointment.clinicProcedure.procedure.name}</p>
                      <DoctorNameCell appointmentId={appointment.id} doctorName={appointment.doctorName} />
                    </TableCell>
                    <TableCell>
                      <Badge variant={appointmentStatusVariant[appointment.status]}>{appointmentStatusLabels[appointment.status]}</Badge>
                    </TableCell>
                    <TableCell>
                      <ReminderBadge status={appointment.reminderStatus} />
                    </TableCell>
                    <TableCell className="min-w-64 whitespace-normal">
                      <AppointmentActions
                        appointmentId={appointment.id}
                        status={appointment.status}
                        reminderStatus={appointment.reminderStatus}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}
