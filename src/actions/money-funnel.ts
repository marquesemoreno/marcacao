"use server";

import { prisma } from "@/lib/prisma";
import { requireClinicManager } from "@/lib/session";
import { getClinicChatReport } from "@/actions/clinic";
import { loadAgenda } from "@/lib/agenda-server";
import { todayInBahia } from "@/lib/agenda-ui";
import { buildMoneyFunnel, countAgendaForFunnel, funnelMonthRange, type FunnelPeriod } from "@/lib/money-funnel";

/** Relatórios › Caminho do dinheiro. Só gestão. Cada fonte falha sozinha (vira "sem dado"
 * só naquela etapa). Fatia 2: atendimento e agenda; marketing/financeiro/resultado na fatia 3. */
export async function getMoneyFunnel(period: FunnelPeriod) {
  const { clinicId } = await requireClinicManager();
  const range = funnelMonthRange(period, todayInBahia());

  const [clinic, chat, agenda] = await Promise.allSettled([
    prisma.clinic.findUnique({ where: { id: clinicId }, select: { defaultTicket: true } }),
    getClinicChatReport(period),
    loadAgenda(clinicId, range.from, range.to),
  ]);

  const ticket = clinic.status === "fulfilled" ? clinic.value?.defaultTicket : null;
  const c = chat.status === "fulfilled" ? chat.value : null;
  const ag = agenda.status === "fulfilled" ? agenda.value : null;

  const funnel = buildMoneyFunnel({
    ticketCentavos: ticket == null ? null : Math.round(Number(ticket) * 100),
    marketing: null,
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
    financeiro: null,
    resultado: null,
  });

  return { ...funnel, range, agendaDiasSemPonte: ag?.bridgeFailedDays ?? [] };
}
