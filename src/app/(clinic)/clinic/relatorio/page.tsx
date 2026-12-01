import { Suspense } from "react";
import { ManagerOnly, currentUserCan, currentUserIsManager } from "@/components/clinic/manager-only";
import { PeriodFilter } from "@/components/clinic/period-filter";
import { PageHeader } from "@/components/clinic/page-header";
import { ReportSelectFilter } from "@/components/clinic/report-filters";
import {
  HorizontalBarChart,
  SentimentBar,
  VerticalBarChart,
} from "@/components/clinic/report-charts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { ReportExportButton } from "@/components/clinic/report-export-button";
import {
  getClinicInfo,
  getClinicChatReport,
  getClinicAppointmentsReport,
  getClinicManagementReport,
  getDistinctConversationTags,
  getDistinctDoctorNames,
  getDistinctAcquisitionChannels,
  listClinicProcedures,
  getClinicCampaignReport,
  getClinicCampaignBreakdown,
} from "@/actions/clinic";
import { CampaignBreakdownTable } from "@/components/clinic/campaign-breakdown-table";
import { getClinicReportInsights } from "@/actions/clinic-insights";
import { getClinicNpsReport } from "@/actions/clinic-nps";
import { NpsCard } from "@/components/clinic/nps-card";
import { BudgetConversionCard } from "@/components/clinic/budget-conversion-card";
import { getBudgetConversionReport } from "@/actions/budget-followup";
import { HoursSavedCard } from "@/components/clinic/hours-saved-card";
import { getHoursSavedReport } from "@/actions/hours-saved";
import { WeekForecastSection } from "@/components/clinic/week-forecast-card";
import { ReportTabs } from "@/components/clinic/bi/report-tabs";
import { BillingTab } from "@/components/clinic/bi/billing-tab";
import { FinanceTab } from "@/components/clinic/bi/finance-tab";
import { DreTab } from "@/components/clinic/bi/dre-tab";
import { FiscalTab } from "@/components/clinic/bi/fiscal-tab";
import { FiscalNotas } from "@/components/clinic/bi/fiscal-notas";
import { CadastrosTab } from "@/components/clinic/bi/cadastros-tab";
import { ContasPagarTab } from "@/components/clinic/bi/contas-pagar-tab";
import { StockTab } from "@/components/clinic/bi/stock-tab";
import { MarcadoresTab } from "@/components/clinic/bi/marcadores-tab";
import { OccupancyTab, parseOccupancyPeriod } from "@/components/clinic/bi/occupancy-tab";
import { ReguaReturnCard } from "@/components/clinic/regua-return-card";
import { getReguaReturnReport } from "@/actions/regua-return";
import { SlotRecoveryCard } from "@/components/clinic/slot-recovery-card";
import { getSlotRecoveryReport } from "@/actions/slot-recovery";
import { ReportAiSummary } from "@/components/clinic/report-ai-summary";
import { AgendaRiskBlock, FunnelCard, PatientsCard, WeeklyTrendCard } from "@/components/clinic/report-insights-blocks";
import { buildInsightFacts, computeFunnel } from "@/lib/report-insights";
import Link from "next/link";
import { isProcedureAgenda } from "@/lib/doctor-names";
import { formatDurationHuman, SLA_CRITICAL_MINUTES, SLA_WARNING_MINUTES } from "@/lib/sla-calculator";
import { ReportDelta } from "@/components/clinic/report-delta";
import { HighlightTile, KpiPill } from "@/components/clinic/report-hero";
import {
  UNIDENTIFIED_CHANNEL,
  MIN_ATTENDANT_VOLUME,
  topConverter,
  type OutcomeGroup,
} from "@/lib/report-metrics";
import { parsePeriodKey, periodLabels, periodWindow, type PeriodKey } from "@/lib/report-period";
import { formatCurrency, appointmentStatusLabels } from "@/lib/format";
import {
  CheckCircle2,
  XCircle,
  RotateCcw,
  Clock,
  ShieldCheck,
  Wallet,
  X,
  ChevronRight,
  CalendarCheck,
  Timer,
  BellRing,
} from "lucide-react";

export const metadata = { title: "Relatórios" };

/** Cor por status — mesma semântica já usada em appointmentStatusVariant (format.ts),
 * cada família de cor distinta (nunca duas cores parecidas pra status diferentes). */
const STATUS_COLOR_CLASS = {
  PENDING: "bg-amber-500",
  CONFIRMED: "bg-sky-500",
  COMPLETED: "bg-emerald-500",
  CANCELLED: "bg-rose-500",
  NO_SHOW: "bg-slate-500",
} as const;

/** Cor da barra por grupo de desfecho ("Por que as conversas terminaram"). */
const OUTCOME_COLOR: Record<OutcomeGroup, string> = {
  agendou: "bg-emerald-500",
  perdido: "bg-rose-500",
  outro: "bg-sky-500",
  sem_desfecho: "bg-slate-400",
};

/** Percentual no formato brasileiro (64,1%). */
const pctBR = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

const BASE = "/clinic/relatorio";
const card = "glass-surface";

export const dynamic = "force-dynamic";
export const revalidate = 0;
/** Caixa de entrada do financeiro lê foto/PDF pela IA dentro da server action (B3). */
export const maxDuration = 60;

type RelatorioPageProps = {
  searchParams: Promise<{
    periodo?: string;
    days?: string;
    tag?: string;
    doctor?: string;
    procedure?: string;
    channel?: string;
    aba?: string;
    mes?: string;
    meses?: string;
  }>;
};

/** Fundo em gradiente suave do Relatório (piloto de estilo, 09/11/2026). */
function ReportCanvas({ gap, children }: { gap: string; children: React.ReactNode }) {
  return (
    <div className="soft-canvas flex-1 overflow-y-auto font-sans text-slate-900 dark:text-slate-100">
      <div className={`${gap} mx-auto w-full max-w-7xl p-6 md:p-8`}>{children}</div>
    </div>
  );
}

/** Título de bloco (Resultado / Equipe e operação / Origem dos pacientes). */
function BlockHeading({ id, title, hint }: { id: string; title: string; hint: string }) {
  return (
    <div className="border-b border-slate-900/10 pb-2 dark:border-white/10">
      <h2 id={id} className="scroll-mt-20 text-lg font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
      <p className="text-xs text-slate-600 dark:text-slate-400">{hint}</p>
    </div>
  );
}

/** Aviso nas seções que não mudam com os filtros de tag/canal (só aparece com filtro ativo). */
function NotFiltered({ show }: { show: boolean }) {
  if (!show) return null;
  return <p className="text-xs text-amber-800 dark:text-amber-300">Esta seção não muda com os filtros de tag e canal.</p>;
}

/** Cartões secundários do bloco "Funil e evolução": saem do `Promise.all` da página (que, com uma
 * conexão só, virava fila) e carregam em streaming, sem segurar o resto do relatório. */
async function FunnelExtras({ period }: { period: PeriodKey }) {
  const [nps, budgetConversion, hoursSaved, reguaReturn, slotRecovery] = await Promise.all([
    getClinicNpsReport(period),
    getBudgetConversionReport(period).catch(() => null),
    getHoursSavedReport(period).catch(() => null),
    getReguaReturnReport(period).catch(() => null),
    getSlotRecoveryReport(period).catch(() => null),
  ]);
  return (
    <>
      {hoursSaved && <HoursSavedCard data={hoursSaved} />}
      {reguaReturn && <ReguaReturnCard data={reguaReturn} />}
      {slotRecovery && <SlotRecoveryCard data={slotRecovery} />}
      {budgetConversion && <BudgetConversionCard data={budgetConversion} />}
      <NpsCard nps={nps} />
    </>
  );
}

export default async function ClinicReportPage({
  searchParams,
}: RelatorioPageProps) {
  const params = await searchParams;
  if (!(await currentUserCan("relatorios"))) return <ManagerOnly />;
  const isManager = await currentUserIsManager();
  const biTab = params.aba === "faturamento" || params.aba === "financeiro" || params.aba === "dre" || params.aba === "estoque" ? params.aba : null;
  if (params.aba === "marcadores") {
    return (
      <ReportCanvas gap="space-y-6">
        <PageHeader title="Relatórios" subtitle="Pacientes indicados por parceiros (marcadores)." />
        <ReportTabs active="marcadores" isManager={isManager} />
        <Suspense key={`marcadores-${params.periodo ?? params.days ?? ""}`} fallback={<p className="text-sm text-slate-500">Carregando…</p>}>
          <MarcadoresTab periodo={params.periodo} days={params.days} />
        </Suspense>
      </ReportCanvas>
    );
  }
  if (params.aba === "fiscal") {
    if (!isManager) return <ManagerOnly />;
    return (
      <ReportCanvas gap="space-y-6">
        <PageHeader title="Relatórios" subtitle="Ficha fiscal dos serviços pela reforma tributária. Só a gestão vê esta aba." />
        <ReportTabs active="fiscal" isManager />
        <Suspense fallback={<p className="text-sm text-slate-500">Conferindo as fichas…</p>}>
          <FiscalTab />
        </Suspense>
      </ReportCanvas>
    );
  }
  if (params.aba === "notas") {
    if (!isManager) return <ManagerOnly />;
    return (
      <ReportCanvas gap="space-y-6">
        <PageHeader title="Relatórios" subtitle="Notas fiscais emitidas, lidas do XML e conferidas nota a nota. Só a gestão vê esta aba." />
        <ReportTabs active="notas" isManager />
        <Suspense fallback={<p className="text-sm text-slate-500">Lendo as notas…</p>}>
          <FiscalNotas />
        </Suspense>
      </ReportCanvas>
    );
  }
  if (params.aba === "pagar") {
    if (!isManager) return <ManagerOnly />;
    return (
      <ReportCanvas gap="space-y-6">
        <PageHeader title="Relatórios" subtitle="Contas a pagar com rateio e competência, aprovação pela gestão. Só a gestão vê esta aba." />
        <ReportTabs active="pagar" isManager />
        <Suspense fallback={<p className="text-sm text-slate-500">Lendo as contas…</p>}>
          <ContasPagarTab />
        </Suspense>
      </ReportCanvas>
    );
  }
  if (params.aba === "cadastros") {
    if (!isManager) return <ManagerOnly />;
    return (
      <ReportCanvas gap="space-y-6">
        <PageHeader title="Relatórios" subtitle="Cadastros do financeiro: centros de custo, contas bancárias, contrapartes e filiais. Só a gestão vê esta aba." />
        <ReportTabs active="cadastros" isManager />
        <Suspense fallback={<p className="text-sm text-slate-500">Lendo os cadastros…</p>}>
          <CadastrosTab />
        </Suspense>
      </ReportCanvas>
    );
  }
  if (params.aba === "ocupacao") {
    if (!isManager) return <ManagerOnly />;
    const occPeriod = parseOccupancyPeriod(params.periodo);
    return (
      <ReportCanvas gap="space-y-6">
        <PageHeader title="Relatórios" subtitle="Ocupação dos consultórios e salas, pela agenda. Só a gestão vê esta aba." />
        <ReportTabs active="ocupacao" isManager />
        <Suspense key={`ocupacao-${occPeriod}`} fallback={<p className="text-sm text-slate-500">Lendo a agenda…</p>}>
          <OccupancyTab period={occPeriod} />
        </Suspense>
      </ReportCanvas>
    );
  }
  if (biTab) {
    if (!isManager) return <ManagerOnly />;
    return (
      <ReportCanvas gap="space-y-6">
        <PageHeader title="Relatórios" subtitle="Lido do sistema da clínica (só leitura). Só a gestão vê esta aba." />
        <ReportTabs active={biTab} isManager />
        <Suspense key={`${biTab}-${params.mes ?? ""}-${params.meses ?? ""}`} fallback={<p className="text-sm text-slate-500">Lendo o sistema da clínica…</p>}>
          {biTab === "faturamento" ? (
            <BillingTab month={params.mes} />
          ) : biTab === "financeiro" ? (
            <FinanceTab month={params.mes} />
          ) : biTab === "dre" ? (
            <DreTab month={params.mes} meses={params.meses} />
          ) : (
            <StockTab />
          )}
        </Suspense>
      </ReportCanvas>
    );
  }
  const period = parsePeriodKey(params.periodo, params.days);
  const labels = periodLabels(period);
  const tags = params.tag ? [params.tag] : undefined;

  const clinic = await getClinicInfo();
  const isExclusive = Boolean(clinic.whatsappInstance);
  const [
    chatReport,
    appointmentsReport,
    tagOptions,
    doctorOptions,
    procedureOptions,
    management,
    channelOptions,
    campaigns,
    prevChat,
    prevManagement,
    campaignBreakdown,
    insights,
  ] = await Promise.all([
    getClinicChatReport(period, tags, params.channel),
    isExclusive
      ? Promise.resolve(null)
      : getClinicAppointmentsReport(period, params.doctor, params.procedure),
    getDistinctConversationTags(period),
    isExclusive ? Promise.resolve([]) : getDistinctDoctorNames(),
    isExclusive ? Promise.resolve([]) : listClinicProcedures(),
    getClinicManagementReport(period, params.channel),
    getDistinctAcquisitionChannels(period),
    getClinicCampaignReport(period),
    // Janela de comparação ("↑ 8 pts vs setembro").
    getClinicChatReport(period, tags, params.channel, true),
    getClinicManagementReport(period, params.channel, true),
    getClinicCampaignBreakdown(period),
    getClinicReportInsights(period),
  ]);
  const rs = chatReport.responseStats;
  const prevRs = prevChat.responseStats;
  const outcomes = chatReport.outcomes;
  const topChannel = management.channelConversion.find(
    (c) => c.scheduled > 0 && c.channel !== UNIDENTIFIED_CHANNEL,
  );
  const slaTone = (min: number | null) =>
    min === null
      ? "text-slate-900 dark:text-slate-100"
      : min <= SLA_WARNING_MINUTES
        ? "text-emerald-700 dark:text-emerald-400"
        : min <= SLA_CRITICAL_MINUTES
          ? "text-amber-700 dark:text-amber-400"
          : "text-rose-700 dark:text-rose-400";
  const topAttendantId = topConverter(management.attendants);

  // Funil: conversas → respondidas pela equipe → com desfecho → agendaram.
  const funnel = computeFunnel({
    total: chatReport.totalConversations,
    answered: rs.answered,
    withOutcome: outcomes.withOutcome,
    scheduled: chatReport.totalAgendados,
    lost: outcomes.lostTotal,
    noOutcome: outcomes.noOutcome,
    ticket: management.ticket,
  });
  // Dia com mais risco: só conta dia com volume (≥ 10 lembrados) pra não alarmar por 1 caso.
  const riskiestWeekday =
    insights.agenda?.byWeekday.filter((w) => w.reminded >= 10).sort((a, b) => b.riskPct - a.riskPct)[0] ?? null;
  const insightFacts = buildInsightFacts({
    conversionRate: { current: chatReport.conversionRate, previous: prevChat.conversionRate },
    medianFirstReplyMin: { current: rs.medianFirstResponseMin, previous: prevRs.medianFirstResponseMin },
    conversations: { current: chatReport.totalConversations, previous: prevChat.totalConversations },
    topLostReason: outcomes.topLossReason
      ? { label: outcomes.topLossReason.label.replace("Perdido — ", ""), count: outcomes.topLossReason.count }
      : null,
    biggestDrop: funnel.biggestDrop,
    riskiestWeekday,
    opportunity: funnel.opportunity,
  });
  const kindTotal =
    management.kindDistribution.CONSULTA +
    management.kindDistribution.RETORNO +
    management.kindDistribution.EXAME;

  // Filtros ativos — visíveis na página (antes só iam pro CSV) e removíveis um a um.
  const procedureName = params.procedure
    ? procedureOptions.find((cp) => cp.procedureId === params.procedure)?.procedure.name ?? params.procedure
    : null;
  const activeFilters = [
    params.tag ? { key: "tag", label: `Tag: ${params.tag}` } : null,
    params.channel ? { key: "channel", label: `Canal: ${params.channel}` } : null,
    params.doctor ? { key: "doctor", label: `Médico: ${params.doctor}` } : null,
    procedureName ? { key: "procedure", label: `Procedimento: ${procedureName}` } : null,
  ].filter((f): f is { key: string; label: string } => f !== null);
  const conversationFiltered = Boolean(params.tag || params.channel);
  const urlWithout = (key: string) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v && k !== key && k !== "days") next.set(k, v);
    next.set("periodo", period);
    return `${BASE}?${next.toString()}`;
  };

  const win = periodWindow(period, false);
  const fmtDate = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const windowEnd = win.until ? new Date(win.until.getTime() - 1) : new Date();
  const csvPeriodLabel = `${labels.title} (${fmtDate(win.since)} a ${fmtDate(windowEnd)})`;

  return (
    <ReportCanvas gap="space-y-10">
      <div className="space-y-3">
        <div className="flex flex-col items-start justify-between gap-3 xl:flex-row xl:items-center">
          <PageHeader
            title="Relatórios"
            subtitle={`${chatReport.totalConversations} conversa(s) · ${labels.title} · ${clinic.tradeName}`}
          />
          <div className="flex min-w-0 flex-wrap items-center gap-2 xl:justify-end">
            <ReportSelectFilter
              basePath={BASE}
              paramKey="tag"
              placeholder="Tag"
              options={[
                { value: "_all", label: "Todas as tags" },
                ...tagOptions.map((t) => ({ value: t, label: t })),
              ]}
            />
            <ReportSelectFilter
              basePath={BASE}
              paramKey="channel"
              placeholder="Canal"
              options={[
                { value: "_all", label: "Todos os canais" },
                ...channelOptions.map((c) => ({ value: c, label: c })),
              ]}
            />
            <PeriodFilter basePath={BASE} />
            <ReportExportButton
              clinic={clinic.tradeName}
              periodKey={period}
              periodLabel={csvPeriodLabel}
              filters={activeFilters.map((f) => f.label)}
              rows={[
                ["Conversas no período", chatReport.totalConversations],
                ["Conversas resolvidas", chatReport.totalResolved],
                ["Conversas com desfecho (base da conversão)", outcomes.withOutcome],
                ["Encerradas sem desfecho (inatividade/sem resposta)", outcomes.noOutcome],
                ["Conversão em agendamento (%)", chatReport.conversionRate ?? "—"],
                ["Pacientes perdidos", outcomes.lostTotal],
                ...outcomes.rows.map((o) => [`Desfecho: ${o.label}`, o.count] as [string, string | number]),
                ["Mediana de 1ª resposta (min, horário comercial)", rs.medianFirstResponseMin ?? "—"],
                ["Mediana de resolução (min, horário comercial)", rs.medianResolutionMin ?? "—"],
                [`Respondidas em até ${SLA_WARNING_MINUTES} min (%)`, rs.withinSlaPct ?? "—"],
                ["Sentimento positivo (%)", chatReport.sentimentPositivePct],
                ["Sentimento neutro (%)", chatReport.sentimentNeutroPct],
                ["Sentimento negativo (%)", chatReport.sentimentNegativoPct],
                ...management.attendants.flatMap(
                  (a) =>
                    [
                      [`Atendente ${a.userName}: atendimentos`, a.total],
                      [`Atendente ${a.userName}: agendaram`, a.scheduled],
                      [`Atendente ${a.userName}: conversão (%)`, a.conversionRate ?? "—"],
                      [`Atendente ${a.userName}: mediana 1ª resposta (min)`, a.medianFrtSec !== null ? Math.round(a.medianFrtSec / 60) : "—"],
                    ] as [string, string | number][],
                ),
                ["Lembretes enviados", management.confirmations.totalSent],
                ["Confirmaram (%)", management.confirmations.confirmedPct],
                ["Cancelaram (%)", management.confirmations.cancelledPct],
                ["Pediram para remarcar (%)", management.confirmations.rescheduledPct],
                ["Sem resposta ao lembrete (%)", management.confirmations.noReplyPct],
                ["Faturamento estimado (R$) — estimativa", management.estimatedRevenue ?? "—"],
                ["Valor das consultas confirmadas (R$) — estimativa", management.protectedRevenue ?? "—"],
                ...management.channelConversion.map(
                  (c) => [`Agendamentos via ${c.channel}`, c.scheduled] as [string, string | number],
                ),
                ...campaigns.flatMap(
                  (c) =>
                    [
                      [`Campanha ${c.name}: enviadas`, c.stats.sent],
                      [`Campanha ${c.name}: responderam`, c.stats.replied],
                      [`Campanha ${c.name}: agendados`, c.stats.scheduled],
                    ] as [string, string | number][],
                ),
                ...(appointmentsReport
                  ? ([
                      ["Agendamentos no período", appointmentsReport.totalAppointments],
                      ["Taxa de cancelamento/falta (%)", appointmentsReport.cancellationRate],
                      ["Receita do período (R$)", appointmentsReport.revenue],
                    ] as [string, string | number][])
                  : []),
              ]}
            />
          </div>
        </div>
        <ReportTabs active="atendimento" isManager={isManager} />
        {activeFilters.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs" aria-label="Filtros ativos">
            <span className="font-medium text-slate-600 dark:text-slate-400">Filtrando:</span>
            {activeFilters.map((f) => (
              <Link
                key={f.key}
                href={urlWithout(f.key)}
                className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                aria-label={`Remover filtro ${f.label}`}
              >
                {f.label}
                <X className="w-3 h-3" aria-hidden />
              </Link>
            ))}
            <Link href={`${BASE}?periodo=${period}`} className="font-medium text-sky-700 dark:text-sky-400 underline underline-offset-2">
              Limpar filtros
            </Link>
          </div>
        )}
      </div>

      {/* =========================================================================
          RESUMO DO PERÍODO — as 3 perguntas do gestor, com comparação
         ========================================================================= */}
      <section aria-labelledby="resumo-titulo" className="space-y-4">
        <h2 id="resumo-titulo" className="sr-only">
          Resumo — {labels.title}
        </h2>
        <div className="grid gap-3 md:grid-cols-3">
          <KpiPill
            icon={CalendarCheck}
            value={chatReport.conversionRate !== null ? pctBR(chatReport.conversionRate) : "—"}
            label="Conversão em agendamento"
            delta={<ReportDelta variant="chip" current={chatReport.conversionRate} previous={prevChat.conversionRate} unit="pts" better="up" compareLabel={labels.compare} />}
            hint={
              outcomes.withOutcome > 0
                ? `${chatReport.totalAgendados} de ${outcomes.withOutcome} conversa(s) com desfecho`
                : "Nenhuma conversa com desfecho no período."
            }
          />
          <KpiPill
            icon={Timer}
            value={rs.withinSlaPct !== null ? pctBR(rs.withinSlaPct) : "—"}
            valueClass={
              rs.withinSlaPct === null
                ? ""
                : rs.withinSlaPct >= 80
                  ? "text-emerald-700 dark:text-emerald-400"
                  : rs.withinSlaPct >= 50
                    ? "text-amber-700 dark:text-amber-400"
                    : "text-rose-700 dark:text-rose-400"
            }
            label={`Respondidas em até ${SLA_WARNING_MINUTES} min`}
            delta={<ReportDelta variant="chip" current={rs.withinSlaPct} previous={prevRs.withinSlaPct} unit="pts" better="up" compareLabel={labels.compare} />}
            hint={
              rs.withinSlaPct === null
                ? "Nenhuma conversa respondida pela equipe no período."
                : rs.withinSlaPct >= 80
                  ? "Meta atingida (80% ou mais)."
                  : rs.withinSlaPct >= 50
                    ? "Abaixo da meta de 80%."
                    : "Bem abaixo da meta de 80%."
            }
          />
          <KpiPill
            icon={BellRing}
            value={management.confirmations.totalSent > 0 ? pctBR(management.confirmations.confirmedPct) : "—"}
            label="Confirmaram o lembrete"
            delta={
              <ReportDelta
                variant="chip"
                current={management.confirmations.totalSent > 0 ? management.confirmations.confirmedPct : null}
                previous={prevManagement.confirmations.totalSent > 0 ? prevManagement.confirmations.confirmedPct : null}
                unit="pts"
                better="up"
                compareLabel={labels.compare}
              />
            }
            hint={management.confirmations.totalSent === 0 ? "Nenhum lembrete enviado no período." : `${management.confirmations.totalSent} lembrete(s) enviado(s)`}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <HighlightTile
            tone="blue"
            title="Conversas no período"
            value={chatReport.totalConversations.toLocaleString("pt-BR")}
            sub={`${chatReport.totalResolved} finalizada(s)`}
            href="#bloco-funil"
            linkLabel="Ver funil e evolução"
          />
          <HighlightTile
            tone="teal"
            title="Agendaram"
            value={chatReport.totalAgendados.toLocaleString("pt-BR")}
            sub="conversas que viraram agendamento"
            href="#bloco-resultado"
            linkLabel="Ver resultado"
          />
          <HighlightTile
            tone="ink"
            title="Faturamento estimado"
            value={management.estimatedRevenue !== null ? formatCurrency(management.estimatedRevenue) : "—"}
            sub={management.ticket !== null ? `ticket médio de ${formatCurrency(management.ticket)}` : "sem ticket médio cadastrado"}
            href="#valores-estimados"
            linkLabel="Ver valores estimados"
          />
          <HighlightTile
            tone="sun"
            title="Pacientes perdidos"
            value={outcomes.lostTotal.toLocaleString("pt-BR")}
            sub={outcomes.topLossReason ? `principal motivo: ${outcomes.topLossReason.label.replace("Perdido — ", "")}` : "nenhum motivo registrado"}
            href="#bloco-resultado"
            linkLabel="Ver por que as conversas terminaram"
          />
        </div>
      </section>

      <ReportAiSummary clinicName={clinic.tradeName} periodLabel={labels.title} facts={insightFacts} />

      {/* Índice da página: o relatório tem ~5.400 px de altura, e sem isso só rolando se chega
          na Equipe ou na Origem. Fica preso no topo enquanto a pessoa rola. */}
      <nav
        aria-label="Seções do relatório"
        className="glass-surface !rounded-full sticky top-2 z-10 -mx-1 flex gap-1 overflow-x-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {[
          { href: "#bloco-funil", label: "Funil e evolução" },
          ...(insights.agenda ? [{ href: "#bloco-agenda", label: "Agenda" }] : []),
          { href: "#bloco-resultado", label: "Resultado" },
          { href: "#bloco-equipe", label: "Equipe" },
          { href: "#bloco-origem", label: "Origem" },
        ].map((item) => (
          <a
            key={item.href}
            href={item.href}
            className="inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-full px-4 text-sm font-medium text-slate-700 hover:bg-slate-900/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 dark:text-slate-200 dark:hover:bg-white/[0.08] sm:h-9"
          >
            {item.label}
          </a>
        ))}
      </nav>

      {/* =========================================================================
          FUNIL, TENDÊNCIA E PACIENTES
         ========================================================================= */}
      <section aria-labelledby="bloco-funil" className="space-y-6">
        <BlockHeading id="bloco-funil" title="Funil e evolução" hint="Onde os pacientes se perdem, como as semanas evoluem e quantos são novos." />
        <NotFiltered show={conversationFiltered} />
        <FunnelCard funnel={funnel} />
        <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
          <WeeklyTrendCard weeks={insights.trend} />
          <PatientsCard patients={insights.patients} />
        </div>
        <Suspense fallback={null}>
          <WeekForecastSection />
        </Suspense>
        <Suspense key={`extras-${period}`} fallback={<p className="text-sm text-slate-500">Carregando…</p>}>
          <FunnelExtras period={period} />
        </Suspense>
      </section>

      {insights.agenda && (
        <section aria-labelledby="bloco-agenda" className="space-y-6">
          <BlockHeading
            id="bloco-agenda"
            title="Agenda e confirmações"
            hint="Agenda do sistema da clínica cruzada com as respostas ao lembrete de confirmação."
          />
          <AgendaRiskBlock agenda={insights.agenda} />
        </section>
      )}

      {/* =========================================================================
          BLOCO 1 — RESULTADO
         ========================================================================= */}
      <section aria-labelledby="bloco-resultado" className="space-y-6">
        <BlockHeading id="bloco-resultado" title="Resultado" hint="Quantos pacientes agendaram, quantos perdemos e por quê." />

        {/* Por que as conversas terminaram — motivos de finalização, cada um abre a lista. */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Por que as conversas terminaram</h3>
            <p className="text-sm text-slate-700 dark:text-slate-300">
              <span className="font-semibold tabular-nums">{outcomes.lostTotal}</span> paciente(s) perdido(s)
              {outcomes.topLossReason && <> · principal motivo: <span className="font-semibold">{outcomes.topLossReason.label.replace("Perdido — ", "")}</span></>}
              {" "}
              <ReportDelta current={outcomes.lostTotal} previous={prevChat.outcomes.lostTotal} unit="%" better="down" compareLabel={labels.compare} />
            </p>
          </div>
          <div className={`${card} p-5 space-y-3`}>
            {outcomes.rows.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Nenhuma conversa finalizada no período.</p>
            ) : (
              <ul className="space-y-1">
                {outcomes.rows.map((o) => {
                  const max = Math.max(...outcomes.rows.map((r) => r.count));
                  return (
                    <li key={o.reason}>
                      <Link
                        href={`/clinic/contatos?motivo=${encodeURIComponent(o.reason)}`}
                        className="group flex items-center gap-3 rounded-md px-2 py-1.5 -mx-2 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      >
                        <span className="w-40 sm:w-56 shrink-0 truncate text-sm text-slate-700 dark:text-slate-200">{o.label}</span>
                        <span className="flex-1 h-4 flex items-center" aria-hidden>
                          <span className={`h-4 rounded-r-[4px] ${OUTCOME_COLOR[o.group]}`} style={{ width: `${Math.max(2, (o.count / max) * 100)}%` }} />
                        </span>
                        <span className="w-24 shrink-0 text-right text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                          <span className="sr-only">: </span>
                          {o.count} <span className="text-xs font-normal text-slate-500 dark:text-slate-400">({pctBR(o.pct)})</span>
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-400 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Base: {outcomes.resolved} conversa(s) finalizada(s) de {chatReport.totalConversations}. A conversão conta só as{" "}
              {outcomes.withOutcome} com desfecho — {outcomes.noOutcome} encerrada(s) por inatividade ou sem resposta ficam fora,
              para o fechamento automático não derrubar a taxa. Clique num motivo para ver as conversas.
            </p>
          </div>
        </div>

        {/* Confirmações dos lembretes */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Confirmações dos lembretes</h3>
          <NotFiltered show={conversationFiltered} />
          <div className={`${card} p-5 space-y-4`}>
            {management.confirmations.totalSent === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Nenhum lembrete com acompanhamento de resposta no período.
              </p>
            ) : (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 lg:divide-x divide-slate-200 dark:divide-slate-800">
                {[
                  { label: "Confirmaram", value: management.confirmations.confirmed, pctValue: management.confirmations.confirmedPct, hint: 'Responderam "Sim" ao lembrete', Icon: CheckCircle2, iconClass: "text-emerald-600" },
                  { label: "Cancelaram", value: management.confirmations.cancelled, pctValue: management.confirmations.cancelledPct, hint: "Horário liberado para encaixe", Icon: XCircle, iconClass: "text-amber-600" },
                  { label: "Pediram para remarcar", value: management.confirmations.rescheduled, pctValue: management.confirmations.rescheduledPct, hint: "A recepção precisa remarcar", Icon: RotateCcw, iconClass: "text-sky-600" },
                  { label: "Não responderam o lembrete", value: management.confirmations.noReply, pctValue: management.confirmations.noReplyPct, hint: "Sem resposta antes da data da consulta", Icon: Clock, iconClass: "text-slate-400" },
                ].map((m) => (
                  <div key={m.label} className="space-y-1.5 lg:px-4 lg:first:pl-0">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{m.label}</span>
                      <m.Icon className={`w-4 h-4 ${m.iconClass}`} aria-hidden />
                    </div>
                    <p className="text-2xl font-semibold tabular-nums">
                      {m.value}{" "}
                      <span className="text-sm text-slate-500 dark:text-slate-400">({pctBR(m.pctValue)})</span>
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{m.hint}</p>
                  </div>
                ))}
              </div>
            )}
            {management.confirmations.totalSent > 0 && (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Base: {management.confirmations.totalSent} lembrete(s) automático(s) enviado(s) no período. Lembretes
                enviados há menos de 1 dia ainda não contam como sem resposta.
              </p>
            )}
          </div>
        </div>

        {/* AGENDAMENTOS — só pra clínicas do marketplace (não exclusivas de WhatsApp) */}
        {appointmentsReport && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Agendamentos</h3>
              <div className="flex flex-wrap items-center gap-2">
                <ReportSelectFilter
                  basePath={BASE}
                  paramKey="doctor"
                  placeholder="Médico"
                  options={[{ value: "_all", label: "Todos os médicos" }, ...doctorOptions.map((d) => ({ value: d, label: d }))]}
                />
                <ReportSelectFilter
                  basePath={BASE}
                  paramKey="procedure"
                  placeholder="Procedimento"
                  options={[
                    { value: "_all", label: "Todos os procedimentos" },
                    ...procedureOptions.map((cp) => ({ value: cp.procedureId, label: cp.procedure.name })),
                  ]}
                />
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Médico e procedimento filtram só esta seção.{params.channel ? " O filtro de canal não se aplica aqui." : ""}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className={`${card} p-5 space-y-1.5`}>
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Agendamentos no período</span>
                <p className="text-2xl font-semibold tabular-nums">{appointmentsReport.totalAppointments}</p>
                <p className="text-xs text-slate-600 dark:text-slate-400">{appointmentsReport.countByStatus.COMPLETED} realizados</p>
              </div>
              <div className={`${card} p-5 space-y-1.5`}>
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Cancelamento ou falta</span>
                <p className="text-2xl font-semibold tabular-nums">{pctBR(appointmentsReport.cancellationRate)}</p>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {appointmentsReport.countByStatus.CANCELLED} cancelados, {appointmentsReport.countByStatus.NO_SHOW} faltas
                </p>
              </div>
              <div className={`${card} p-5 space-y-1.5`}>
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Receita do período</span>
                <p className="text-2xl font-semibold tabular-nums">{formatCurrency(appointmentsReport.revenue)}</p>
                <p className="text-xs text-slate-600 dark:text-slate-400">Consultas realizadas</p>
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className={`${card} p-5 space-y-3`}>
                <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Procedimentos mais agendados</p>
                <HorizontalBarChart data={appointmentsReport.topProcedures.map((p) => ({ label: p.name, value: p.count, colorClass: "bg-sky-500" }))} />
              </div>
              <div className={`${card} p-5 space-y-3`}>
                <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Agendamentos por status</p>
                <HorizontalBarChart
                  data={(Object.keys(appointmentsReport.countByStatus) as (keyof typeof appointmentsReport.countByStatus)[]).map((status) => ({
                    label: appointmentStatusLabels[status],
                    value: appointmentsReport.countByStatus[status],
                    colorClass: STATUS_COLOR_CLASS[status],
                  }))}
                />
              </div>
            </div>
          </div>
        )}

        {/* VALORES ESTIMADOS — marcados como estimativa */}
        <div className="space-y-3">
          <h3 id="valores-estimados" className="flex scroll-mt-6 items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            Valores estimados
            <span className="rounded-full border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-px text-xs font-semibold text-amber-800 dark:text-amber-300">
              Estimativa
            </span>
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">Calculados com o ticket médio de consulta — não são valores recebidos.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className={`${card} p-5 space-y-1.5`}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Faturamento estimado</span>
                <Wallet className="w-4 h-4 text-slate-400" aria-hidden />
              </div>
              <p className="text-2xl font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                {management.estimatedRevenue !== null ? formatCurrency(management.estimatedRevenue) : "—"}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {management.scheduledCount} conversa(s) do WhatsApp finalizadas como agendamento
                {management.ticket !== null ? ` × ticket médio de ${formatCurrency(management.ticket)}` : " — sem ticket médio cadastrado"}
              </p>
            </div>
            <div className={`${card} p-5 space-y-1.5`}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Valor das consultas confirmadas</span>
                <ShieldCheck className="w-4 h-4 text-slate-400" aria-hidden />
              </div>
              <p className="text-2xl font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                {management.protectedRevenue !== null ? formatCurrency(management.protectedRevenue) : "—"}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {management.confirmations.confirmed} consulta(s) confirmada(s) pelos lembretes automáticos
                {management.ticket !== null ? ` × ticket médio de ${formatCurrency(management.ticket)}` : " — sem ticket médio cadastrado"}
              </p>
            </div>
          </div>
          {management.ticket === null && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {/* "Preços e Horários" não aparece no menu de clínicas com WhatsApp exclusivo —
                  não mandar pra uma tela que o perfil não enxerga. */}
              {isExclusive ? (
                "Para estimar valores, peça à equipe do Conecta Saúde para cadastrar o ticket médio de consulta da clínica."
              ) : (
                <>
                  Para estimar valores, informe o ticket médio de consulta em{" "}
                  <Link href="/clinic/precos" className="font-medium text-sky-700 dark:text-sky-400 underline underline-offset-2">
                    Preços e Horários
                  </Link>
                  .
                </>
              )}
            </p>
          )}
        </div>
      </section>

      {/* =========================================================================
          BLOCO 2 — EQUIPE E OPERAÇÃO
         ========================================================================= */}
      <section aria-labelledby="bloco-equipe" className="space-y-6">
        <BlockHeading id="bloco-equipe" title="Equipe e operação" hint="Velocidade de resposta, quem atendeu e quando os pacientes escrevem." />

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className={`${card} p-5 space-y-2`}>
            {/* D3: mediana, só horário de expediente e só conversas com resposta humana. */}
            <h3 className="text-xs font-medium text-slate-600 dark:text-slate-400">Tempo de atendimento (mediana, horário comercial)</h3>
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500 dark:text-slate-400">1ª resposta</span>
              <span className={`text-sm font-bold tabular-nums ${slaTone(rs.medianFirstResponseMin)}`}>
                {rs.medianFirstResponseMin !== null ? formatDurationHuman(rs.medianFirstResponseMin) : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500 dark:text-slate-400">Resolução</span>
              <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {rs.medianResolutionMin !== null ? formatDurationHuman(rs.medianResolutionMin) : "—"}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {rs.answered > 0
                ? `${rs.answered} conversa(s) com resposta da equipe${rs.unanswered > 0 ? `; ${rs.unanswered} sem resposta ficaram de fora` : ""}.`
                : "Sem tempos: nenhuma conversa teve resposta da equipe no período."}
            </p>
          </div>

          <div className={`${card} lg:col-span-2 overflow-hidden`}>
            <h3 className="px-5 pt-4 pb-2 text-sm font-semibold text-slate-900 dark:text-slate-100">Desempenho da equipe</h3>
            {management.attendants.length === 0 ? (
              <p className="px-5 pb-5 text-xs text-slate-500 dark:text-slate-400">Nenhuma conversa atribuída no período.</p>
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50 dark:bg-slate-800/50">
                      <TableHead className="pl-5 text-xs">Atendente</TableHead>
                      <TableHead className="text-right text-xs">Atendimentos</TableHead>
                      <TableHead className="text-right text-xs">1ª resposta (mediana)</TableHead>
                      <TableHead className="text-right text-xs">Agendaram</TableHead>
                      <TableHead className="pr-5 text-right text-xs">Conversão</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {management.attendants.map((a) => (
                      <TableRow key={a.userId}>
                        <TableCell className="pl-5 font-medium">
                          <span className="inline-flex items-center gap-2">
                            <Link href={`/clinic/contatos?atendente=${a.userId}`} className="hover:underline underline-offset-2">
                              {a.userName}
                            </Link>
                            {a.userId === topAttendantId && (
                              <Badge variant="secondary" className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                                Maior conversão
                              </Badge>
                            )}
                          </span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{a.total}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {a.medianFrtSec !== null ? formatDurationHuman(a.medianFrtSec / 60) : "—"}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{a.scheduled}</TableCell>
                        <TableCell className="pr-5 text-right tabular-nums font-semibold">
                          {a.conversionRate !== null ? pctBR(a.conversionRate) : "—"}
                          <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">de {a.withOutcome}</span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="px-5 py-3 text-xs text-slate-600 dark:text-slate-400">
                  Conversão sobre as conversas com desfecho de cada atendente. O selo “Maior conversão” exige ao menos{" "}
                  {MIN_ATTENDANT_VOLUME} conversas com desfecho. Clique no nome para ver as conversas.
                </p>
              </>
            )}
          </div>
        </div>

        <details className={`group ${card} p-5 space-y-3`}>
          <summary className="cursor-pointer text-sm font-medium text-slate-700 dark:text-slate-300">
            Sentimento das conversas auditadas
          </summary>
          <SentimentBar
            positivePct={chatReport.sentimentPositivePct}
            neutroPct={chatReport.sentimentNeutroPct}
            negativoPct={chatReport.sentimentNegativoPct}
          />
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {chatReport.sentimentAuditedCount} conversa(s) auditada(s) por IA / regras automáticas no período.
          </p>
        </details>

        <div className="space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Horários de pico</h3>
          <NotFiltered show={conversationFiltered} />
          <div className={`${card} p-5 space-y-3`}>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Mensagens recebidas por faixa horária (08h–18h, horário de Brasília)
            </p>
            <VerticalBarChart data={management.hourlyInbound.map((b) => ({ label: `${String(b.hour).padStart(2, "0")}h`, value: b.count }))} />
          </div>
        </div>
      </section>

      {/* =========================================================================
          BLOCO 3 — ORIGEM DOS PACIENTES
         ========================================================================= */}
      <section aria-labelledby="bloco-origem" className="space-y-6">
        <BlockHeading id="bloco-origem" title="Origem dos pacientes" hint="De onde vêm os pacientes que agendam e o que eles procuram." />

        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Conversão por canal de aquisição</h3>
            {topChannel && (
              <p className="text-sm text-slate-700 dark:text-slate-300">
                Mais agendamentos: <span className="font-semibold">{topChannel.channel}</span> ({topChannel.scheduled})
              </p>
            )}
          </div>
          <div className={`${card} overflow-hidden`}>
            {management.channelConversion.length === 0 ? (
              <p className="p-5 text-xs text-slate-500 dark:text-slate-400">Nenhuma conversa no período.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50 dark:bg-slate-800/50">
                    <TableHead className="pl-5 text-xs">Canal</TableHead>
                    <TableHead className="text-right text-xs">Conversas</TableHead>
                    <TableHead className="text-right text-xs">Agendaram</TableHead>
                    <TableHead className="text-right text-xs">Conversão</TableHead>
                    <TableHead className="pr-5 text-right text-xs">Receita estimada</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {management.channelConversion.map((c) => (
                    <TableRow key={c.channel}>
                      <TableCell className="pl-5 font-medium">{c.channel}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.conversations}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.scheduled}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.conversionRate !== null ? pctBR(c.conversionRate) : "—"}</TableCell>
                      <TableCell className="pr-5 text-right tabular-nums font-semibold">
                        {c.estimatedRevenue !== null ? formatCurrency(c.estimatedRevenue) : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Canal detectado na 1ª mensagem do paciente (anúncio do Meta, UTM ou texto de campanha). “Não identificado” =
            conversas anteriores ao rastreamento ou abertas por lembrete/disparo da clínica. Mostra todos os canais, mesmo
            com o filtro de canal ativo.
          </p>
        </div>

        {/* POR CAMPANHA — canal + campanha da 1ª mensagem (anúncio, utm, #site-…) */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Por campanha</h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Campanha = canal + nome do anúncio, utm_campaign ou código do link (ex.: #site-vasectomia — gere os links em
            Configurações › Links). {campaignBreakdown.month
              ? "Informe quanto foi investido no mês para ver custo por lead, por agendamento e retorno."
              : "Escolha \"Este mês\" ou \"Mês passado\" para informar o investimento e ver custo e retorno."}
          </p>
          <div className={`${card} overflow-hidden`}>
            <CampaignBreakdownTable rows={campaignBreakdown.rows} month={campaignBreakdown.month} />
          </div>
        </div>

        {/* CAMPANHAS DE DISPARO — progresso e retorno (em andamento ou do período) */}
        {campaigns.length > 0 && (
          <div className="space-y-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Campanhas de disparo</h3>
            <NotFiltered show={conversationFiltered} />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {campaigns.map((c) => {
                const s = c.stats;
                const progress = s.total > 0 ? Math.round(((s.sent + s.failed + s.optedOut + s.noConsent) / s.total) * 100) : 0;
                return (
                  <div key={c.id} className={`${card} p-5 space-y-4`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm truncate">{c.name}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          Criada em {new Date(c.createdAt).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}
                          {c.tag && <> · tag <span className="font-medium text-slate-700 dark:text-slate-300">{c.tag}</span></>}
                        </p>
                      </div>
                      <Badge variant="outline">
                        {c.status === "RUNNING" ? "Enviando" : c.status === "PAUSED" ? "Pausada" : "Concluída"}
                      </Badge>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                        <span>{s.sent} de {s.total} enviadas</span>
                        <span>{s.pending} na fila</span>
                      </div>
                      <div className="h-2 rounded-[4px] bg-slate-100 dark:bg-slate-800 overflow-hidden" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Progresso do envio de ${c.name}`}>
                        <div className="h-full bg-emerald-600" style={{ width: `${progress}%` }} />
                      </div>
                    </div>

                    <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <dt className="text-xs text-slate-600 dark:text-slate-400">Responderam</dt>
                        <dd className="text-lg font-semibold tabular-nums">{s.replied}</dd>
                        <dd className="text-xs text-slate-600 dark:text-slate-400">{pctBR(s.replyRate)} das enviadas</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-600 dark:text-slate-400">Agendados</dt>
                        <dd className="text-lg font-semibold tabular-nums">{s.scheduled}</dd>
                        <dd className="text-xs text-slate-600 dark:text-slate-400">etapa Agendado no CRM</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-600 dark:text-slate-400">Pediram para sair</dt>
                        <dd className="text-lg font-semibold tabular-nums">{s.optedOut}</dd>
                      </div>
                      {s.noConsent > 0 && (
                        <div>
                          <dt className="text-xs text-slate-600 dark:text-slate-400">Sem consentimento</dt>
                          <dd className="text-lg font-semibold tabular-nums">{s.noConsent}</dd>
                          <dd className="text-xs text-slate-600 dark:text-slate-400">não receberam (LGPD)</dd>
                        </div>
                      )}
                      <div>
                        <dt className="text-xs text-slate-600 dark:text-slate-400">Não entregues</dt>
                        <dd className="text-lg font-semibold tabular-nums">{s.failed}</dd>
                        <dd className="text-xs text-slate-600 dark:text-slate-400">ex.: número sem WhatsApp</dd>
                      </div>
                    </dl>
                    {s.byVariant && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs tabular-nums">
                          <caption className="mb-1 text-left text-xs font-medium text-slate-700 dark:text-slate-300">
                            Por {c.variantLabels[0]?.startsWith("Texto") ? "texto" : "modelo"} (sorteado entre os pacientes)
                          </caption>
                          <thead className="text-slate-600 dark:text-slate-400">
                            <tr>
                              <th scope="col" className="py-1 pr-2 text-left font-medium">{c.variantLabels[0]?.startsWith("Texto") ? "Texto" : "Modelo"}</th>
                              <th scope="col" className="py-1 px-2 text-right font-medium">Enviadas</th>
                              <th scope="col" className="py-1 px-2 text-right font-medium">Responderam</th>
                              <th scope="col" className="py-1 px-2 text-right font-medium">Agendados</th>
                              <th scope="col" className="py-1 pl-2 text-right font-medium">Saíram</th>
                            </tr>
                          </thead>
                          <tbody className="text-slate-800 dark:text-slate-200">
                            {(() => {
                              const best = Math.max(...s.byVariant.filter((v) => v.sent >= 30).map((v) => v.replyRate), -1);
                              return s.byVariant.map((v, i) => (
                                <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                                  <th scope="row" className="py-1 pr-2 text-left font-normal">
                                    {c.variantLabels[i] ?? `Variação ${i + 1}`}
                                    {v.sent >= 30 && v.replyRate === best && best > 0 && (
                                      <span className="ml-1 rounded bg-emerald-100 px-1 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200">mais respostas</span>
                                    )}
                                  </th>
                                  <td className="py-1 px-2 text-right">{v.sent}</td>
                                  <td className="py-1 px-2 text-right">{v.replied} <span className="text-slate-500 dark:text-slate-400">({pctBR(v.replyRate)})</span></td>
                                  <td className="py-1 px-2 text-right">{v.scheduled}</td>
                                  <td className="py-1 pl-2 text-right">{v.optedOut}</td>
                                </tr>
                              ));
                            })()}
                          </tbody>
                        </table>
                        {s.byVariant.some((v) => v.sent < 30) && (
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Com menos de 30 envios por {c.variantLabels[0]?.startsWith("Texto") ? "texto" : "modelo"}, a diferença ainda pode ser acaso.</p>
                        )}
                      </div>
                    )}
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Resposta = mensagem da paciente em até 7 dias depois de receber.
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* DEMANDA POR MÉDICO E PROCEDIMENTO */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Demanda por médico e tipo de atendimento</h3>
          {/* D2: base diferente do "Faturamento estimado" (que conta conversas finalizadas
              como agendamento) — aqui são agendamentos gravados no Conecta Saúde. */}
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Base: agendamentos registrados no Conecta Saúde (pelo painel ou pela integração com o sistema da clínica) —
            diferente das conversas do WhatsApp finalizadas como agendamento.
          </p>
          <NotFiltered show={conversationFiltered} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className={`${card} p-5 space-y-3`}>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Médicos mais procurados</p>
              <HorizontalBarChart
                data={management.topDoctors.filter((d) => !isProcedureAgenda(d.name)).map((d) => ({ label: d.name, value: d.count, colorClass: "bg-sky-500" }))}
              />
            </div>
            <div className={`${card} p-5 space-y-3`}>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Tipo de atendimento</p>
              <HorizontalBarChart
                data={[
                  { label: "Consulta nova", value: management.kindDistribution.CONSULTA, colorClass: "bg-sky-500" },
                  { label: "Retorno", value: management.kindDistribution.RETORNO, colorClass: "bg-violet-500" },
                  { label: "Exame/procedimento", value: management.kindDistribution.EXAME, colorClass: "bg-emerald-500" },
                ]}
              />
              {kindTotal > 0 && (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {kindTotal} agendamento(s) registrado(s) no Conecta Saúde no período.
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    </ReportCanvas>
  );
}
