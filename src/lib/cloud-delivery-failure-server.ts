import "server-only";
import { prisma } from "@/lib/prisma";
import { sendEmailViaResend } from "@/lib/resend";
import { classifyCloudFailure, parseCloudErrorCode } from "@/lib/cloud-delivery-failure";

/** Pausa automática por erro da conta: 7 dias (a gestão retoma em Disparos ao regularizar). */
const ACCOUNT_PAUSE_MS = 7 * 86_400_000;
/** Janela pra casar a mensagem do lembrete com o registro do lembrete (gravados juntos). */
const REMINDER_MATCH_MS = 10 * 60_000;
const ALERT_DEDUP_MS = 12 * 3_600_000;

const phoneVariants = (phone: string) => {
  const d = phone.replace(/\D/g, "");
  if (d.length === 13) return [d, d.slice(0, 4) + d.slice(5)];
  if (d.length === 12) return [d, d.slice(0, 4) + "9" + d.slice(4)];
  return [d];
};

/** Status "failed" da API oficial (webhook whatsapp-cloud) para uma mensagem que nós
 * enviamos: disparo ou lembrete. Ver cloud-delivery-failure.ts. Nunca lança. */
export async function applyCloudDeliveryFailure(clinicId: string, keyId: string, error: string | undefined): Promise<void> {
  try {
    const failure = classifyCloudFailure(parseCloudErrorCode(error));

    // Disparo (wamid guardado em providerMessageId pelo broadcast.ts).
    const recipient = await prisma.broadcastRecipient.findFirst({ where: { providerMessageId: keyId }, select: { id: true } });
    if (recipient) {
      await prisma.broadcastRecipient.update({
        where: { id: recipient.id },
        data: failure.retry
          ? { status: "PENDING", sentAt: null, variantIndex: null, providerMessageId: null, deliveryStatus: null }
          : { status: "FAILED", errorMessage: failure.label, deliveryStatus: "FAILED", deliveryAt: new Date() },
      });
    }

    // Lembrete de confirmação (mensagem automática no Chat com o wamid).
    const message = await prisma.message.findUnique({
      where: { whatsappKeyId: keyId },
      select: { id: true, conversationId: true, createdAt: true, senderUserId: true, conversation: { select: { contact: { select: { phone: true } } } } },
    });
    if (message && !message.senderUserId) {
      const at = message.createdAt.getTime();
      const log = await prisma.bridgeReminderLog.findFirst({
        where: {
          clinicId,
          phone: { in: phoneVariants(message.conversation.contact.phone ?? "") },
          OR: [
            { sentAt: { gte: new Date(at - REMINDER_MATCH_MS), lte: new Date(at + REMINDER_MATCH_MS) } },
            { secondSentAt: { gte: new Date(at - REMINDER_MATCH_MS), lte: new Date(at + REMINDER_MATCH_MS) } },
          ],
        },
        select: { id: true, sentAt: true, secondSentAt: true },
      });
      if (log) {
        const isSecond = !!log.secondSentAt && Math.abs(log.secondSentAt.getTime() - at) < Math.abs(log.sentAt.getTime() - at);
        if (failure.retry) {
          if (isSecond) await prisma.bridgeReminderLog.update({ where: { id: log.id }, data: { secondSentAt: null } });
          else await prisma.bridgeReminderLog.delete({ where: { id: log.id } });
        }
        await prisma.message.create({
          data: {
            conversationId: message.conversationId,
            direction: "OUTBOUND",
            type: "INTERNAL_NOTE",
            status: "SENT",
            content: failure.retry
              ? `⚠️ O lembrete de confirmação não chegou ao paciente: ${failure.label}. Ele volta para a fila e sai de novo quando os lembretes forem retomados.`
              : `⚠️ O lembrete de confirmação não chegou ao paciente: ${failure.label}. Confirme por telefone.`,
          },
        });
      }
    }

    if (failure.scope === "account") await pauseClinicForAccountBlock(clinicId, failure.label);
  } catch (err) {
    console.error("Falha ao tratar erro de entrega da API oficial:", err instanceof Error ? err.message.split("\n")[0] : err);
  }
}

/** Erro da conta: o resto da fila falharia igual. Pausa lembretes e campanhas e avisa por
 * e-mail (HEALTH_ALERT_EMAIL, como a checagem de saúde) — no máximo 1 e-mail a cada 12 h. */
async function pauseClinicForAccountBlock(clinicId: string, label: string) {
  const now = new Date();
  await prisma.hospitalIntegration.updateMany({
    where: { clinicId, OR: [{ remindersPausedUntil: null }, { remindersPausedUntil: { lt: now } }] },
    data: { remindersPausedUntil: new Date(now.getTime() + ACCOUNT_PAUSE_MS) },
  });
  await prisma.broadcastCampaign.updateMany({ where: { clinicId, channel: "WHATSAPP", status: "RUNNING" }, data: { status: "PAUSED" } });

  const recent = await prisma.webhookLog.findFirst({
    where: { event: "whatsapp_cloud.account_block", createdAt: { gte: new Date(now.getTime() - ALERT_DEDUP_MS) }, payload: { path: ["clinicId"], equals: clinicId } },
    select: { id: true },
  });
  if (recent) return;
  await prisma.webhookLog.create({ data: { event: "whatsapp_cloud.account_block", payload: { clinicId, label }, status: "PAUSED", responseCode: null } });

  const to = process.env.HEALTH_ALERT_EMAIL;
  if (!to || !process.env.RESEND_API_KEY || !process.env.BROADCAST_EMAIL_FROM) return;
  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { tradeName: true } });
  const name = clinic?.tradeName ?? "clínica";
  const text = [
    `A Meta está recusando as mensagens da ${name} pela API oficial: ${label}.`,
    "",
    "Pausamos automaticamente os lembretes de confirmação e as campanhas desta clínica — as mensagens recusadas voltaram para a fila.",
    "Depois de resolver na Meta (Business Suite › Faturamento e pagamentos), a gestão retoma em Disparos: lembretes (botão de pausa) e a campanha.",
    "Respostas do Chat a quem escreveu nas últimas 24 h continuam saindo.",
  ].join("\n");
  await sendEmailViaResend({
    apiKey: process.env.RESEND_API_KEY,
    from: process.env.BROADCAST_EMAIL_FROM,
    to,
    subject: `🔴 Conecta Saúde: WhatsApp da ${name} recusando mensagens (${label})`,
    text,
    html: `<p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>`,
  });
}
