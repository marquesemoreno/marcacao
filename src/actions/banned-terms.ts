"use server";

import { NoticeError } from "@/lib/notice";
import { prisma } from "@/lib/prisma";
import { requireClinicManager, requireClinicSession } from "@/lib/session";
import { parseBannedTerms } from "@/lib/banned-terms";

/** Termos que a clínica não quer nos textos da IA (src/lib/banned-terms.ts) — página IA.
 * A clínica vem sempre da sessão; só a gestão muda. */
export async function getBannedTermsSetting() {
  const { clinicId, userId } = await requireClinicSession();
  const [config, user] = await Promise.all([
    prisma.aiAttendantConfig.findUnique({ where: { clinicId }, select: { bannedTerms: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { isManager: true } }),
  ]);
  return { terms: config?.bannedTerms ?? [], canEdit: !!user?.isManager };
}

export async function setBannedTerms(raw: string) {
  const { clinicId } = await requireClinicManager();
  const text = String(raw ?? "");
  if (text.length > 2000) throw new NoticeError("Lista grande demais: até 30 termos de até 40 letras.");
  const bannedTerms = parseBannedTerms(text);
  // Cria a config desligada se a clínica ainda não tem atendente: a lista vale também
  // para o Assistente de Marketing.
  await prisma.aiAttendantConfig.upsert({
    where: { clinicId },
    update: { bannedTerms },
    create: { clinicId, instructions: "", bannedTerms },
  });
  return getBannedTermsSetting();
}
