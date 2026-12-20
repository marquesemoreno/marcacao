import type { AppointmentStatus } from "@prisma/client";
import { CalendarDays } from "lucide-react";
import { PageHeader } from "@/components/clinic/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { StatusFilter } from "@/components/clinic/status-filter";
import { AppointmentActions } from "@/components/clinic/appointment-actions";
import { DoctorNameCell } from "@/components/clinic/doctor-name-cell";
import { listClinicAppointments } from "@/actions/clinic";
import { appointmentStatusLabels, appointmentStatusVariant, formatDate } from "@/lib/format";

export const metadata = { title: "Agendamentos" };

export const dynamic = "force-dynamic";
export const revalidate = 0;

type AgendamentosPageProps = {
  searchParams: Promise<{ status?: string }>;
};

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
                    <TableCell className="min-w-64 whitespace-normal">
                      <AppointmentActions
                        appointmentId={appointment.id}
                        status={appointment.status}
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
