"use server";

import { requireClinicSession } from "@/lib/session";
import { resumoUsoDaClinica } from "@/lib/ai-uso-server";

/** Consumo de IA (Prioridade 3, item 15): a clínica vê o próprio (o admin fica em admin-ai-uso.ts). */
const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

export async function getUsoIaClinica() {
  const { clinicId } = await requireClinicSession();
  return resumoUsoDaClinica(clinicId, hoje().slice(0, 7));
}
