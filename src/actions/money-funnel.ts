"use server";

import { prisma } from "@/lib/prisma";
import { requireClinicManager } from "@/lib/session";
import { getClinicChatReport } from "@/actions/clinic";
import { loadAgenda } from "@/lib/agenda-server";
import { todayInBahia } from "@/lib/agenda-ui";
import { getCruzamento } from "@/actions/fin-cruzamento";
import { getOwnerDre } from "@/actions/fin-dre";
import { buildMoneyFunnel, countAgendaForFunnel, funnelMonthRange, type FunnelPeriod } from "@/lib/money-funnel";
import { countClinicalFunnel, visitKindFromProcedure, type IndicationStatus } from "@/lib/clinical-indication";
import { autoCloseRealizedIndications } from "@/lib/clinical-indication-server";
import { loadConvenios } from "@/lib/fin/convenios-server";
import { isDemoClinicCnpj } from "@/lib/demo-clinic";
import type { CampaignMetric } from "@/lib/ads/ads-http";

/** Relatórios › Caminho do dinheiro. Só gestão. Cada fonte falha sozinha (vira "sem dado"
 * só naquela etapa). Financeiro e Resultado só para quem já usa o módulo Financeiro: o
 * Cruzamento criaria a entidade financeira de quem não usa. */
export async function getMoneyFunnel(period: FunnelPeriod) {
  const { clinicId } = await requireClinicManager();
  const today = todayInBahia();
  const range = funnelMonthRange(period, today);

  // Funil clínico: null enquanto a clínica não anotou nenhuma indicação até o fim do período
  // ("ainda não medido", nunca zero). Antes de contar, fecha as que a agenda mostra realizadas.
  const indicacoes = async () => {
    await autoCloseRealizedIndications(clinicId, today);
    const first = await prisma.clinicalIndication.findFirst({ where: { clinicId, day: { lte: range.to } }, select: { id: true } });
    if (!first) return null;
    const select = { sourceKey: true, status: true, day: true, valueCentavos: true } as const;
    const [mes, abertas] = await Promise.all([
      prisma.clinicalIndication.findMany({ where: { clinicId, day: { gte: range.from, lte: range.to } }, select }),
      prisma.clinicalIndication.findMany({ where: { clinicId, status: "ABERTA" }, select }),
    ]);
    const map = (l: typeof mes) => l.map((i) => ({ sourceKey: i.sourceKey, status: i.status as IndicationStatus, createdDay: i.day, valueCentavos: i.valueCentavos }));
    return { mes: map(mes), abertas: map(abertas) };
  };

  // Anúncios: a API guarda só os últimos 30 dias, então só entram no mês corrente. Conta sem
  // sincronizar há 3 dias, ou em outra moeda, fica de fora (não mistura dado velho).
  const anuncios = async () => {
    if (period !== "mes") return null;
    const clinicRow = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { cnpj: true } });
    if (isDemoClinicCnpj(clinicRow?.cnpj)) return { impressoes: 48_200, cliques: 1_130, gastoCentavos: 186_000 };
    const conns = await prisma.adAccountConnection.findMany({
      where: { clinicId, status: "ACTIVE", lastSyncAt: { gte: new Date(Date.now() - 3 * 86_400_000) } },
      select: { metrics: true, currency: true },
    });
    const rows = conns.filter((c) => !c.currency || c.currency === "BRL").flatMap((c) => (Array.isArray(c.metrics) ? (c.metrics as CampaignMetric[]) : []));
    if (rows.length === 0) return null;
    return {
      impressoes: rows.reduce((t, r) => t + (r.impressions || 0), 0),
      cliques: rows.reduce((t, r) => t + (r.clicks || 0), 0),
      gastoCentavos: Math.round(rows.reduce((t, r) => t + (r.cost || 0), 0) * 100),
    };
  };

  const usaFinanceiro = !!(await prisma.finEntidade.findUnique({ where: { clinicId }, select: { id: true } }).catch(() => null));
  const [clinic, chat, agenda, spends, cruz, dre, ind, conv, ads] = await Promise.allSettled([
    prisma.clinic.findUnique({ where: { id: clinicId }, select: { defaultTicket: true } }),
    getClinicChatReport(period),
    loadAgenda(clinicId, range.from, range.to),
    prisma.campaignSpend.findMany({ where: { clinicId, month: range.month }, select: { amount: true } }),
    usaFinanceiro ? getCruzamento(range.month) : Promise.resolve(null),
    usaFinanceiro ? getOwnerDre(range.month) : Promise.resolve(null),
    indicacoes(),
    // Só leitura da ponte: não cria entidade financeira, então vale mesmo para quem não usa o módulo.
    loadConvenios(clinicId, today, { from: range.from, to: range.to }),
    anuncios(),
  ]);
  const ok = <T,>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);
  const sp = ok(spends);
  const cz = ok(cruz);
  const dr = ok(dre);
  const receita = dr?.ok ? dr.dre.subtotais.receitaBruta : 0;
  const resultado = dr?.ok ? dr.dre.subtotais.resultadoLiquido : 0;

  const ticket = clinic.status === "fulfilled" ? clinic.value?.defaultTicket : null;
  const c = chat.status === "fulfilled" ? chat.value : null;
  const ag = agenda.status === "fulfilled" ? agenda.value : null;
  const ix = ok(ind);
  const cv = ok(conv);
  // Consulta atendida = marcada Atendido na Agenda, que não é exame/procedimento.
  const consultasAtendidas = (ag?.items ?? []).filter((i) => i.status === "COMPLETED" && visitKindFromProcedure(i.procedure) !== "EXAME").length;
  const clinico = ix && countClinicalFunnel({ consultasAtendidas, today, indications: ix.mes });

  const funnel = buildMoneyFunnel({
    ticketCentavos: ticket == null ? null : Math.round(Number(ticket) * 100),
    // Lead = conversa do mês (mesmo recorte do Atendimento); investimento = o lançado por campanha.
    marketing: c && {
      leads: c.totalConversations,
      investimentoCentavos: sp && sp.length > 0 ? Math.round(sp.reduce((t, s) => t + Number(s.amount), 0) * 100) : null,
      anuncios: ok(ads),
    },
    atendimento: c && {
      conversas: c.totalConversations,
      atendidas: c.responseStats.answered,
      comDesfecho: c.outcomes.withOutcome,
      agendaram: c.totalAgendados,
      perdidos: c.outcomes.lostTotal,
      semDesfecho: c.outcomes.noOutcome,
    },
    agenda: ag && countAgendaForFunnel(ag.items),
    consultorio: clinico && {
      consultas: clinico.consultas,
      comIndicacao: clinico.comIndicacao,
      comRealizada: clinico.comRealizada,
      abertas30: countClinicalFunnel({ consultasAtendidas: 0, today, indications: ix!.abertas }).abertas30,
    },
    financeiro: cz?.ok
      ? {
          faturadoCentavos: cz.totais.faturadoCentavos,
          notasCentavos: cz.temNotas ? cz.totais.notasCentavos : null,
          recebidoCentavos: cz.temExtrato ? cz.totais.recebidoCentavos : null,
        }
      : null,
    convenios:
      cv?.status === "ok"
        ? {
            atrasado30Centavos: cv.lotes.convenios.reduce((t, c) => t + c.faixas.slice(1).reduce((u, f) => u + f.centavos, 0), 0),
            naoEnviadas: cv.faturamento.totais.naoEnviadas,
            naoEnviadasCentavos: cv.faturamento.totais.naoEnviadasCentavos,
            perdaNoMesCentavos: cv.lotes.totais.perdaNoPeriodoCentavos,
          }
        : null,
    // DRE sem nada classificado dá tudo zero: isso é "sem dado", não resultado zero.
    resultado: dr?.ok && (receita !== 0 || resultado !== 0) ? { receitaCentavos: receita, resultadoCentavos: resultado } : null,
  });

  return { ...funnel, range, agendaDiasSemPonte: ag?.bridgeFailedDays ?? [] };
}
