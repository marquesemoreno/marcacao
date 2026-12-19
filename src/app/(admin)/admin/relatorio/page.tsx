import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getFinancialReport, getAttendantPerformanceReport, getConversationQualityReport } from "@/actions/admin";
import { formatCurrency } from "@/lib/format";
import { Clock, Trophy, CheckCircle2, XCircle, TrendingUp } from "lucide-react";
import { PageHeader } from "@/components/clinic/page-header";
import { KpiPill } from "@/components/clinic/report-hero";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** Formata segundos como "3 min"/"1h 20min" pros indicadores de tempo — null vira "—"
 * (nenhuma conversa auditada ainda tem esse dado). */
function formatDurationLabel(seconds: number | null): string {
  if (seconds === null) return "—";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}min` : `${hours}h`;
}

const cardTitle = "text-sm font-semibold text-slate-800 dark:text-slate-200";
const head = "text-xs font-medium text-slate-600 dark:text-slate-400";

export default async function AdminReportPage() {
  const [financialReport, attendantReport, qualityReport] = await Promise.all([
    getFinancialReport(),
    getAttendantPerformanceReport(),
    getConversationQualityReport(),
  ]);

  const totals = financialReport.reduce(
    (acc, clinic) => ({
      appointments: acc.appointments + clinic.totalAppointments,
      revenue: acc.revenue + clinic.revenue,
      commission: acc.commission + clinic.commission,
    }),
    { appointments: 0, revenue: 0, commission: 0 }
  );

  const { overview, attendantStats } = attendantReport;

  return (
    <div className="soft-canvas h-full overflow-y-auto text-slate-900 dark:text-slate-100">
      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6 md:p-8">
        <PageHeader title="Relatórios" subtitle="Atendimento da recepção e faturamento por clínica" search={false} />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {/* tmrMinutes mede da abertura até finalizar, não a 1ª resposta; sem conversa finalizada
              a action devolve um número padrão, então aqui vira "—". */}
          <KpiPill
            icon={Clock}
            value={overview.totalResolved > 0 ? formatDurationLabel(overview.tmrMinutes * 60) : "—"}
            label="Tempo médio até finalizar"
          />
          <KpiPill
            icon={TrendingUp}
            value={`${overview.globalConversionRate.toLocaleString("pt-BR")}%`}
            label="Conversão em consulta"
            hint={`${overview.totalAgendados} agendamentos de ${overview.totalResolved} finalizadas`}
          />
          <KpiPill icon={CheckCircle2} value={String(overview.totalResolved)} label="Conversas finalizadas" hint={`${overview.totalCancelados} cancelamentos`} />
          <KpiPill icon={Trophy} value={overview.topAttendant} valueClass="!text-lg break-words" label="Maior conversão da equipe" />
        </div>

        <div className="glass-surface p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className={cardTitle}>Equipe da recepção</h2>
            <span className="shrink-0 text-xs tabular-nums text-slate-500">
              {attendantStats.length} atendente{attendantStats.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="-mx-5 px-3">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className={head}>Atendente</TableHead>
                  <TableHead className={head}>Clínica</TableHead>
                  <TableHead className={head}>Assumidas</TableHead>
                  <TableHead className={head}>Em aberto agora</TableHead>
                  <TableHead className={head}>Finalizadas</TableHead>
                  <TableHead className={head}>Conversão</TableHead>
                  <TableHead className={head}>Desfechos</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {attendantStats.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center text-muted-foreground py-6">
                      Nenhum atendente registrado até o momento.
                    </TableCell>
                  </TableRow>
                ) : (
                  attendantStats.map((attendant, idx) => (
                    <TableRow key={attendant.id}>
                      <TableCell className="font-medium">
                        <span className="mr-2 inline-block w-5 text-right tabular-nums text-slate-500">{idx + 1}</span>
                        {attendant.name}
                      </TableCell>
                      <TableCell className="text-slate-600 dark:text-slate-400">{attendant.clinicName}</TableCell>
                      <TableCell className="tabular-nums">
                        {attendant.assignedCount}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {attendant.openCount}/{attendant.maxConcurrentChats}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {attendant.resolvedCount}
                      </TableCell>
                      <TableCell className="font-semibold tabular-nums">
                        {attendant.conversionRate.toLocaleString("pt-BR")}%
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> {attendant.reasonsCount.AGENDAMENTO_CONCLUIDO} agendados
                          </span>
                          <span className="text-rose-700 dark:text-rose-300 flex items-center gap-1">
                            <XCircle className="w-3.5 h-3.5" /> {attendant.reasonsCount.CANCELAMENTO} cancelados
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>

        <div className="glass-surface p-5 space-y-4">
          <div>
            <h2 className={cardTitle}>Faturamento por clínica</h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              Receita e comissão calculadas sobre agendamentos com status <strong>Concluído</strong>.
            </p>
          </div>

          <div className="-mx-5 px-3">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className={head}>Clínica</TableHead>
                  <TableHead className={head}>Agendamentos</TableHead>
                  <TableHead className={head}>Concluídos</TableHead>
                  <TableHead className={head}>Receita</TableHead>
                  <TableHead className={head}>Comissão da plataforma</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {financialReport.map((clinic) => (
                  <TableRow key={clinic.id}>
                    <TableCell className="font-medium">{clinic.tradeName}</TableCell>
                    <TableCell className="tabular-nums">{clinic.totalAppointments}</TableCell>
                    <TableCell className="tabular-nums">{clinic.completedCount}</TableCell>
                    <TableCell className="font-medium tabular-nums">{formatCurrency(clinic.revenue)}</TableCell>
                    <TableCell className="tabular-nums">
                      {formatCurrency(clinic.commission)}{" "}
                      <span className="text-xs text-slate-500">
                        ({clinic.commissionRate.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%)
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow className="font-semibold">
                  <TableCell>Total</TableCell>
                  <TableCell className="tabular-nums">{totals.appointments}</TableCell>
                  <TableCell className="tabular-nums">—</TableCell>
                  <TableCell className="tabular-nums">{formatCurrency(totals.revenue)}</TableCell>
                  <TableCell className="tabular-nums">{formatCurrency(totals.commission)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        </div>

        <div className="glass-surface p-5 space-y-4">
          <div>
            <h2 className={cardTitle}>Qualidade do atendimento, lida pela IA</h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              Gerada ao finalizar cada conversa. As finalizadas antes de o recurso existir não entram.
            </p>
          </div>

          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: "Até a 1ª resposta", value: formatDurationLabel(qualityReport.avgFrtSec) },
              { label: "Até finalizar", value: formatDurationLabel(qualityReport.avgTtrSec) },
              { label: "Sentimento positivo", value: qualityReport.totalAudited > 0 ? `${qualityReport.sentimentPositivePct}%` : "—" },
              { label: "Sentimento negativo", value: qualityReport.totalAudited > 0 ? `${qualityReport.sentimentNegativoPct}%` : "—" },
            ].map((item) => (
              <div key={item.label} className="glass-well p-4">
                <dt className="text-xs font-medium text-slate-600 dark:text-slate-400">{item.label}</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums">{item.value}</dd>
              </div>
            ))}
          </dl>

          {qualityReport.totalAudited === 0 ? (
            <p className="py-4 text-center text-sm text-slate-600 dark:text-slate-400">
              Nenhuma conversa avaliada ainda.
            </p>
          ) : qualityReport.negativeConversations.length > 0 ? (
            <div className="-mx-5 px-3">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={head}>Clínica</TableHead>
                    <TableHead className={head}>Data</TableHead>
                    <TableHead className={head}>Resumo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {qualityReport.negativeConversations.map((c) => (
                    <TableRow key={c.conversationId}>
                      <TableCell className="text-slate-600 dark:text-slate-400">{c.clinicName}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums text-slate-500">
                        {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(c.date)}
                      </TableCell>
                      <TableCell className="min-w-64 whitespace-normal">{c.summary}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
