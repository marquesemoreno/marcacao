"use server";

import { prisma } from "@/lib/prisma";
import { requireClinicManager } from "@/lib/session";
import { getClinicChatReport } from "@/actions/clinic";
import { loadAgenda } from "@/lib/agenda-server";
import { todayInBahia } from "@/lib/agenda-ui";
import { getCruzamento } from "@/actions/fin-cruzamento";
import { getOwnerDre } from "@/actions/fin-dre";
import { buildMoneyFunnel, countAgendaForFunnel, funnelMonthRange, type FunnelPeriod } from "@/lib/money-funnel";

/** Relatórios › Caminho do dinheiro. Só gestão. Cada fonte falha sozinha (vira "sem dado"
 * só naquela etapa). Financeiro e Resultado só para quem já usa o módulo Financeiro: o
 * Cruzamento criaria a entidade financeira de quem não usa. */
export async function getMoneyFunnel(period: FunnelPeriod) {
  const { clinicId } = await requireClinicManager();
  const range = funnelMonthRange(period, todayInBahia());

  const usaFinanceiro = !!(await prisma.finEntidade.findUnique({ where: { clinicId }, select: { id: true } }).catch(() => null));
  const [clinic, chat, agenda, spends, cruz, dre] = await Promise.allSettled([
    prisma.clinic.findUnique({ where: { id: clinicId }, select: { defaultTicket: true } }),
    getClinicChatReport(period),
    loadAgenda(clinicId, range.from, range.to),
    prisma.campaignSpend.findMany({ where: { clinicId, month: range.month }, select: { amount: true } }),
    usaFinanceiro ? getCruzamento(range.month) : Promise.resolve(null),
    usaFinanceiro ? getOwnerDre(range.month) : Promise.resolve(null),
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

  const funnel = buildMoneyFunnel({
    ticketCentavos: ticket == null ? null : Math.round(Number(ticket) * 100),
    // Lead = conversa do mês (mesmo recorte do Atendimento); investimento = o lançado por campanha.
    marketing: c && {
      leads: c.totalConversations,
      investimentoCentavos: sp && sp.length > 0 ? Math.round(sp.reduce((t, s) => t + Number(s.amount), 0) * 100) : null,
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
    consultorio: null,
    financeiro: cz?.ok
      ? {
          faturadoCentavos: cz.totais.faturadoCentavos,
          notasCentavos: cz.temNotas ? cz.totais.notasCentavos : null,
          recebidoCentavos: cz.temExtrato ? cz.totais.recebidoCentavos : null,
        }
      : null,
    // DRE sem nada classificado dá tudo zero: isso é "sem dado", não resultado zero.
    resultado: dr?.ok && (receita !== 0 || resultado !== 0) ? { receitaCentavos: receita, resultadoCentavos: resultado } : null,
  });

  return { ...funnel, range, agendaDiasSemPonte: ag?.bridgeFailedDays ?? [] };
}
