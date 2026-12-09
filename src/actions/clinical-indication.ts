"use server";

import { prisma } from "@/lib/prisma";
import { requireClinicPermission } from "@/lib/session";
import { recordAudit } from "@/lib/audit-server";
import {
  parseIndicationInput,
  matchRealizations,
  toAgendaVisit,
  detectionWindow,
  canDeleteIndication,
  indicationMessage,
  type IndicationKind,
} from "@/lib/clinical-indication";
import { loadAgenda } from "@/lib/agenda-server";
import { todayInBahia } from "@/lib/agenda-ui";
import { resolveLossReasons } from "@/lib/loss-reasons";
import { errorSummary } from "@/lib/safe-error";

/** Recepção anota, na saída do paciente, o que o médico indicou (funil clínico, 09/12/2026).
 * Dado de saúde: só quem vê a ficha ("ficha.ver"), sempre na clínica da sessão. */
export async function createClinicalIndications(input: {
  source: "BRIDGE" | "LOCAL";
  externalId: string;
  date: string;
  patientName: string;
  phone: string | null;
  doctor: string | null;
  kinds: string[];
  description: string;
  value: string;
}): Promise<{ count: number }> {
  const { clinicId, userId } = await requireClinicPermission("ficha.ver");
  const parsed = parseIndicationInput(input);
  if (input.source !== "BRIDGE" && input.source !== "LOCAL") throw new Error("Origem inválida.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error("Data inválida.");
  if (input.source === "LOCAL") {
    const appt = await prisma.appointment.findFirst({ where: { id: input.externalId, clinicProcedure: { clinicId } }, select: { id: true } });
    if (!appt) throw new Error("Agendamento não encontrado.");
  }
  const sourceKey = `${input.source}:${input.externalId}`.slice(0, 120);
  const base = {
    clinicId,
    sourceKey,
    day: input.date,
    patientName: input.patientName.trim().slice(0, 160) || "Paciente",
    phone: input.phone?.trim().slice(0, 40) || null,
    doctorName: input.doctor?.trim().slice(0, 120) || null,
    description: parsed.description,
    valueCentavos: parsed.valueCentavos,
    createdById: userId,
  };
  const { count } = await prisma.clinicalIndication.createMany({ data: parsed.kinds.map((kind) => ({ ...base, kind })) });
  // Auditoria sem o texto (dado de saúde): só o que foi anotado e onde.
  await recordAudit({
    clinicId,
    userId,
    action: "indication.create",
    entity: `agenda:${input.source}`,
    entityId: input.externalId,
    before: null,
    after: { kinds: parsed.kinds, comValor: parsed.valueCentavos !== null },
  }).catch(() => {});
  return { count };
}

export type OpenIndicationItem = {
  id: string;
  patientName: string;
  phone: string | null;
  doctorName: string | null;
  kind: IndicationKind;
  description: string | null;
  valueCentavos: number | null;
  day: string;
  daysOpen: number;
  conversationId: string | null;
  canDelete: boolean;
  message: string;
};

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Lista "Indicações em aberto". Antes de listar, fecha sozinha as que a agenda mostra
 * realizadas (detecção na leitura, sem cron). */
export async function listOpenIndications(): Promise<{ items: OpenIndicationItem[]; autoClosed: number; lossReasons: { id: string; label: string }[] }> {
  const { clinicId, userId } = await requireClinicPermission("ficha.ver");
  const today = todayInBahia();
  let open = await prisma.clinicalIndication.findMany({
    where: { clinicId, status: "ABERTA" },
    orderBy: { day: "asc" },
    take: 500,
  });

  let autoClosed = 0;
  const detectable = open.filter((i) => i.kind !== "CIRURGIA" && i.phone);
  if (detectable.length) {
    try {
      const { from, to } = detectionWindow(detectable[0].day, today);
      const { items } = await loadAgenda(clinicId, from, to);
      const ids = matchRealizations(
        detectable.map((i) => ({ id: i.id, kind: i.kind as IndicationKind, phone: i.phone, createdDay: i.day, sourceKey: i.sourceKey })),
        items.map(toAgendaVisit),
        today,
      );
      if (ids.length) {
        const r = await prisma.clinicalIndication.updateMany({
          where: { id: { in: ids }, clinicId, status: "ABERTA" },
          data: { status: "REALIZADA", resolvedBy: "AUTO", resolvedAt: new Date() },
        });
        autoClosed = r.count;
        const closed = new Set(ids);
        open = open.filter((i) => !closed.has(i.id));
      }
    } catch (error) {
      // Agenda fora do ar (ponte desligada): a lista sai mesmo assim, sem fechar nada.
      console.error("Falha na detecção de indicações realizadas:", errorSummary(error));
    }
  }

  // Conversa de cada paciente pelos 8 últimos dígitos (mesmo critério da ficha da Agenda).
  const tails = [...new Set(open.map((i) => (i.phone ?? "").replace(/\D/g, "").slice(-8)).filter((t) => t.length === 8))];
  const conversations = tails.length
    ? await prisma.conversation.findMany({
        where: { clinicId, OR: tails.map((t) => ({ contact: { phone: { endsWith: t } } })) },
        orderBy: { lastMessageAt: "desc" },
        select: { id: true, contact: { select: { phone: true } } },
      })
    : [];
  const conversationByTail = new Map<string, string>();
  for (const c of conversations) {
    const t = (c.contact?.phone ?? "").replace(/\D/g, "").slice(-8);
    if (!conversationByTail.has(t)) conversationByTail.set(t, c.id);
  }

  const custom = await prisma.lossReason.findMany({ where: { clinicId }, orderBy: { createdAt: "asc" }, select: { label: true } });
  // Registro de acesso: a lista mostra dado de saúde de vários pacientes.
  await recordAudit({ clinicId, userId, action: "indication.list", entity: "indication", entityId: "lista", before: null, after: { abertas: open.length } }).catch(() => {});

  return {
    autoClosed,
    lossReasons: resolveLossReasons(custom.map((c) => c.label)),
    items: open.map((i) => ({
      id: i.id,
      patientName: i.patientName,
      phone: i.phone,
      doctorName: i.doctorName,
      kind: i.kind as IndicationKind,
      description: i.description,
      valueCentavos: i.valueCentavos,
      day: i.day,
      daysOpen: Math.max(0, daysBetween(i.day, today)),
      conversationId: conversationByTail.get((i.phone ?? "").replace(/\D/g, "").slice(-8)) ?? null,
      canDelete: canDeleteIndication(i.createdAt, today),
      message: indicationMessage(i.patientName, i.kind as IndicationKind),
    })),
  };
}

/** Recepção fecha à mão: "Realizou" ou "Não vai fazer" (com motivo de perda). */
export async function resolveClinicalIndication(id: string, outcome: "REALIZADA" | "DESISTIU", lossReason?: string): Promise<{ error?: string }> {
  const { clinicId, userId } = await requireClinicPermission("ficha.ver");
  if (outcome !== "REALIZADA" && outcome !== "DESISTIU") return { error: "Resultado inválido." };
  let reason: string | null = null;
  if (outcome === "DESISTIU") {
    const custom = await prisma.lossReason.findMany({ where: { clinicId }, select: { label: true } });
    const valid = resolveLossReasons(custom.map((c) => c.label));
    if (!lossReason || !valid.some((r) => r.id === lossReason)) return { error: "Escolha o motivo." };
    reason = lossReason;
  }
  const r = await prisma.clinicalIndication.updateMany({
    where: { id, clinicId, status: "ABERTA" },
    data: { status: outcome, resolvedBy: "MANUAL", lossReason: reason, resolvedAt: new Date() },
  });
  if (r.count === 0) return { error: "Indicação não encontrada ou já fechada." };
  await recordAudit({ clinicId, userId, action: "indication.resolve", entity: "indication", entityId: id, before: null, after: { outcome, lossReason: reason } }).catch(() => {});
  return {};
}

/** Anotação errada: apaga só no mesmo dia. */
export async function deleteClinicalIndication(id: string): Promise<{ error?: string }> {
  const { clinicId, userId } = await requireClinicPermission("ficha.ver");
  const found = await prisma.clinicalIndication.findFirst({ where: { id, clinicId }, select: { createdAt: true } });
  if (!found) return { error: "Indicação não encontrada." };
  if (!canDeleteIndication(found.createdAt, todayInBahia())) return { error: "Só dá para apagar no mesmo dia. Use \"Não vai fazer\"." };
  await prisma.clinicalIndication.deleteMany({ where: { id, clinicId } });
  await recordAudit({ clinicId, userId, action: "indication.delete", entity: "indication", entityId: id, before: null, after: null }).catch(() => {});
  return {};
}
