"use server";

import { prisma } from "@/lib/prisma";
import { requireClinicPermission } from "@/lib/session";
import { recordAudit } from "@/lib/audit-server";
import { parseIndicationInput } from "@/lib/clinical-indication";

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
