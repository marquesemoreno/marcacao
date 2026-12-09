"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireClinicSession } from "@/lib/session";
import { decryptToken } from "@/lib/token-crypto";
import { cloudSendTemplate } from "@/lib/whatsapp-cloud-send";
import { assignOnReply } from "@/lib/conversation-assignment";
import { notifyInboxRealtime } from "@/lib/supabase-server";
import { REOPEN_TEMPLATE_NAME, reopenTemplateParam, reopenTemplateText } from "@/lib/reopen-template";

/** Clínica na API oficial do WhatsApp — o Chat mostra o aviso da janela de 24 h e o botão
 * "Retomar conversa" (no WhatsApp Web não existe esse limite). */
export async function isOfficialWhatsappActive(): Promise<boolean> {
  const { clinicId } = await requireClinicSession();
  return !!(await prisma.whatsappCloudAccount.findFirst({ where: { clinicId, active: true }, select: { id: true } }));
}

/** Manda o modelo aprovado "retomar_conversa" pro paciente calado há mais de 24 h. Quando ele
 * responder, a janela reabre e a recepção volta a escrever normalmente. */
export async function sendReopenTemplate(conversationId: string): Promise<{ success: true } | { success: false; error: string }> {
  const { clinicId, userId } = await requireClinicSession();
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true, clinicId: true, channel: true, assignedUserId: true, contact: { select: { name: true, phone: true } } },
  });
  if (!conversation || conversation.clinicId !== clinicId) return { success: false, error: "Conversa não encontrada." };
  if (conversation.channel !== "WHATSAPP" || !conversation.contact.phone) {
    return { success: false, error: "Só para conversas do WhatsApp com telefone." };
  }
  const account = await prisma.whatsappCloudAccount.findFirst({
    where: { clinicId, active: true },
    select: { phoneNumberId: true, accessToken: true },
  });
  if (!account) return { success: false, error: "A clínica não está na API oficial do WhatsApp." };

  const param = reopenTemplateParam(conversation.contact.name);
  const result = await cloudSendTemplate(
    { phoneNumberId: account.phoneNumberId, token: decryptToken(account.accessToken) },
    conversation.contact.phone,
    { name: REOPEN_TEMPLATE_NAME, language: "pt_BR", bodyParams: [param] },
    "chat.reopen_template"
  );
  if (!result.success) {
    return { success: false, error: "A Meta recusou o envio. Se o modelo “retomar_conversa” ainda não foi aprovado, tente mais tarde." };
  }

  await prisma.message.create({
    data: {
      conversationId,
      direction: "OUTBOUND",
      content: reopenTemplateText(param),
      status: "SENT",
      senderUserId: userId,
      whatsappKeyId: result.keyId ?? null,
    },
  });
  await prisma.conversation.update({
    where: { id: conversationId },
    data: { lastMessageAt: new Date(), status: "OPEN", aiEnabled: false, ...assignOnReply(conversation, userId) },
  });
  revalidatePath("/clinic/inbox");
  notifyInboxRealtime(clinicId).catch(() => {});
  return { success: true };
}
