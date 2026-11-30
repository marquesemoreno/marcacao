"use server";

import { prisma } from "@/lib/prisma";
import { requireClinicPermission } from "@/lib/session";
import { computeAiQuality, type AiQuality } from "@/lib/ai-quality";

/** Qualidade da IA nos últimos `days` dias da clínica da sessão. null = a função do usuário
 * não vê relatórios (o bloco some da tela /clinic/ia). */
export async function getAiQuality(days = 30): Promise<(AiQuality & { days: number }) | null> {
  let clinicId: string;
  try {
    ({ clinicId } = await requireClinicPermission("relatorios"));
  } catch {
    return null;
  }
  const span = Math.min(Math.max(days, 1), 90);
  const since = new Date(Date.now() - span * 86_400_000);
  // Só o necessário para a conta: tipo, resumo (para agrupar os motivos), conversa e hora.
  const actions = await prisma.aiActionLog.findMany({
    where: { clinicId, createdAt: { gte: since } },
    select: { kind: true, summary: true, conversationId: true, createdAt: true },
  });
  const conversationIds = [...new Set(actions.map((a) => a.conversationId))];
  const touches = conversationIds.length
    ? await prisma.message.findMany({
        where: {
          conversationId: { in: conversationIds },
          conversation: { clinicId },
          direction: "OUTBOUND",
          type: { not: "INTERNAL_NOTE" },
          OR: [{ senderUserId: { not: null } }, { sentFromDevice: true }],
          createdAt: { gte: since },
        },
        select: { conversationId: true, createdAt: true },
      })
    : [];
  return { ...computeAiQuality(actions, touches), days: span };
}
