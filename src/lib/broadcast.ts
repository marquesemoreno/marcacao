import { marketingSendDecision, NO_CONSENT_MESSAGE } from "@/lib/marketing-consent";
import "server-only";
import { prisma } from "@/lib/prisma";
import { sendWhatsAppMessage, sendWhatsAppMedia, toggleNinthDigit } from "@/lib/whatsapp";
import { getSignedMediaUrl } from "@/lib/whatsapp-media";
import { technicalDirectorLine, buildBroadcastMessage } from "@/lib/broadcast-csv";
import { pickBroadcastVariant } from "@/lib/broadcast-variants";
import { broadcastMediaFile } from "@/lib/broadcast-attachment";
import { buildTemplateParams, cloudBroadcastMode, parseCloudTemplateVariants, pickCloudTemplate } from "@/lib/broadcast-cloud-template";
import { activeCloudAccount, cloudSendTemplate } from "@/lib/whatsapp-cloud-send";
import { RESCHEDULE_PENDING_TAG } from "@/lib/conversation-tags";
import { skipsMarketingConsent, tagToApplyOnSend } from "@/lib/campaign-kind";
import { cloudCapForClinic, cloudSentToday, lastAutomatedSend } from "@/lib/automated-pacing-server";
import { isWithinReminderWindow, lowPriorityMustYield } from "@/lib/automated-pacing";
import { cloudBatchSize, isMarketingGapElapsed, isWithinMarketingWindow, MARKETING_DAILY_CAP, startOfBrazilDay } from "@/lib/broadcast-schedule";


function randomDelayMs(): number {
  return 1500 + Math.floor(Math.random() * 1500);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Processa um lote pequeno de cada campanha RUNNING — chamado pelo Vercel Cron a cada minuto
 * (src/app/api/cron/broadcast-dispatch), nunca manda a lista inteira de uma vez: é
 * justamente esse throttling que reduz o risco de o número ser banido por spam. */
export async function dispatchNextBatch(): Promise<{ processed: number }> {
  const campaigns = await prisma.broadcastCampaign.findMany({
    where: { status: "RUNNING", channel: "WHATSAPP" },
    include: { clinic: { select: { technicalDirectorName: true, technicalDirectorCrm: true } } },
  });
  let processed = 0;

  const now = new Date();
  for (const campaign of campaigns) {
    // Marketing (tudo que não é aviso de remarcação, com ou sem tag de acompanhamento): só
    // seg–sex 09–17h, 1 por vez com 4–6 min sorteados desde a última enviada e no máximo
    // MARKETING_DAILY_CAP por dia.
    const isMarketing = campaign.tagOnSend !== RESCHEDULE_PENDING_TAG;
    // API oficial: sem modelo aprovado a campanha fica parada (não queima a fila com falhas).
    const cloudAccount = await activeCloudAccount(campaign.clinicId);
    const mode = cloudBroadcastMode({ cloudActive: Boolean(cloudAccount), templateName: campaign.cloudTemplateName });
    if (mode === "MISSING_TEMPLATE") continue;
    const viaCloud = mode === "TEMPLATE" && Boolean(cloudAccount);
    let take = 1;
    if (isMarketing && viaCloud) {
      // Modelo aprovado pela API oficial: lote por minuto e teto diário da clínica
      // (cloudBatchSize em broadcast-schedule.ts) — sem o intervalo de 4–6 min do número
      // não oficial, que nem conta mais para o ritmo dos lembretes (lastAutomatedSend).
      if (!isWithinMarketingWindow(now)) continue;
      if (campaign.lowPriority) {
        const otherCampaignPending = await prisma.broadcastRecipient.count({
          where: {
            status: "PENDING",
            campaign: { clinicId: campaign.clinicId, channel: "WHATSAPP", status: "RUNNING", lowPriority: false, id: { not: campaign.id } },
          },
        });
        if (otherCampaignPending > 0) continue;
      }
      const [clinicSentToday, pending, cap] = await Promise.all([
        cloudSentToday(campaign.clinicId, now),
        prisma.broadcastRecipient.count({ where: { campaignId: campaign.id, status: "PENDING" } }),
        cloudCapForClinic(campaign.clinicId),
      ]);
      take = cloudBatchSize({ sentToday: clinicSentToday, pending, cap });
      if (take === 0) continue;
    } else if (!isMarketing) {
      // Aviso de remarcação: também 1 a cada 4–6 min, no intervalo único da clínica
      // (decisão do usuário em 15/10/2026, pra evitar bloqueio), mas sem esperar o horário
      // das campanhas — sai das 08h às 18h todo dia, como os lembretes, e sem limite diário.
      if (!isWithinReminderWindow(now)) continue;
      const last = await lastAutomatedSend(campaign.clinicId);
      if (!isMarketingGapElapsed(last.at, now, Math.random())) continue;
    } else {
      // Marketing pelo número não oficial: só seg–sex 09–17h, 1 por vez com 4–6 min
      // sorteados desde a última enviada e no máximo MARKETING_DAILY_CAP por dia.
      if (!isWithinMarketingWindow(now)) continue;
      const sentToday = await prisma.broadcastRecipient.count({
        where: { campaignId: campaign.id, status: "SENT", sentAt: { gte: startOfBrazilDay(now) } },
      });
      if (sentToday >= MARKETING_DAILY_CAP) continue;
      // Baixa prioridade cede a vez a outra campanha da clínica com gente na fila. Os
      // lembretes já têm a vez garantida: rodam antes neste mesmo minuto e não alternam
      // com campanha de baixa prioridade (ver marketingCampaignReady).
      if (campaign.lowPriority) {
        const otherCampaignPending = await prisma.broadcastRecipient.count({
          where: {
            status: "PENDING",
            campaign: { clinicId: campaign.clinicId, channel: "WHATSAPP", status: "RUNNING", lowPriority: false, id: { not: campaign.id } },
          },
        });
        if (lowPriorityMustYield({ lowPriority: true, otherCampaignPending: otherCampaignPending > 0, remindersPending: false })) continue;
      }
      // Intervalo único da clínica: conta desde a última mensagem automática de qualquer
      // tipo (lembrete D-1 ou campanha) — nunca saem juntos (ver automated-pacing.ts).
      const last = await lastAutomatedSend(campaign.clinicId);
      if (!isMarketingGapElapsed(last.at, now, Math.random())) continue;
    }

    const recipients = await prisma.broadcastRecipient.findMany({
      where: { campaignId: campaign.id, status: "PENDING" },
      take,
      orderBy: { createdAt: "asc" },
    });

    for (const recipient of recipients) {
      // Pausa curta entre envios só no número não oficial; a API oficial aguenta lote.
      if (processed > 0 && !viaCloud) await sleep(randomDelayMs());
      processed++;

      const contact = await prisma.contact.findUnique({
        where: { phone: recipient.phone },
        select: {
          id: true,
          optedOutOfBroadcastsAt: true,
          clinicProfiles: { where: { clinicId: campaign.clinicId }, select: { marketingConsentAt: true } },
        },
      });
      const isMarcador = Boolean(
        await prisma.marcador.findFirst({
          // Cadastro de marcadores pode estar com ou sem o 9º dígito (importação de 15/10).
          where: { clinicId: campaign.clinicId, active: true, phone: { in: [recipient.phone, toggleNinthDigit(recipient.phone)].filter((p): p is string => !!p) } },
          select: { id: true },
        })
      );
      // Marketing só com consentimento da clínica (LGPD); aviso de remarcação e aviso de
      // serviço das automações são transacionais (ver campaign-kind.ts). Opt-out vale sempre.
      const decision = marketingSendDecision({
        optedOut: Boolean(contact?.optedOutOfBroadcastsAt),
        consentAt: contact?.clinicProfiles[0]?.marketingConsentAt ?? null,
        isMarcador,
        isTransactional: skipsMarketingConsent(campaign.tagOnSend),
        consentOverride: Boolean(campaign.consentOverrideAt),
      });
      if (decision !== "ENVIAR") {
        await prisma.broadcastRecipient.update({
          where: { id: recipient.id },
          data: {
            status: "SKIPPED_OPT_OUT",
            errorMessage: decision === "SEM_CONSENTIMENTO" ? NO_CONSENT_MESSAGE : "Pediu para não receber",
          },
        });
        continue;
      }

      const variables = recipient.variables as Record<string, string>;
      // Até 3 textos por campanha: cada destinatário recebe um (fixo por destinatário).
      const variant = pickBroadcastVariant([campaign.messageTemplate, ...campaign.messageVariants], recipient.id);
      const text = buildBroadcastMessage(variant.text, variables, {
        technicalDirector:
          campaign.tagOnSend === RESCHEDULE_PENDING_TAG
            ? null
            : technicalDirectorLine(campaign.clinic.technicalDirectorName, campaign.clinic.technicalDirectorCrm),
      });

      let result: { success: boolean; skipped: boolean; keyId?: string };
      let templateIndex = 0;
      let failureReason = "Falha ao enviar via WhatsApp";

      if (mode === "TEMPLATE" && cloudAccount) {
        // Modelo aprovado: texto fixo da Meta, sem variações nem imagem; só os {{n}} variam.
        const built = buildTemplateParams(campaign.cloudTemplateParams, variables);
        // Teste A/B/C: até 3 modelos aprovados, um por destinatário (fixo).
        const templatePick = pickCloudTemplate(
          { name: campaign.cloudTemplateName!, language: campaign.cloudTemplateLanguage || "pt_BR", body: campaign.cloudTemplateBody ?? "" },
          parseCloudTemplateVariants(campaign.cloudTemplateVariants),
          recipient.id
        );
        templateIndex = templatePick.index;
        // Modelo com foto no cabeçalho: a imagem anexada à campanha vai em cada envio (link
        // assinado de 1 h — a Meta baixa na hora).
        const headerImageLink = campaign.imagePath ? await getSignedMediaUrl(campaign.imagePath) : null;
        if (!built.ok) {
          result = { success: false, skipped: false };
          failureReason = built.error;
        } else if (campaign.imagePath && !headerImageLink) {
          result = { success: false, skipped: false };
          failureReason = "Falha ao gerar URL da foto do modelo";
        } else {
          result = await cloudSendTemplate(
            cloudAccount,
            recipient.phone,
            { name: templatePick.template.name, language: templatePick.template.language, bodyParams: built.params, headerImageLink },
            "broadcast.sent"
          );
          if (!result.success) failureReason = "Falha ao enviar o modelo pela API oficial";
        }
      } else if (campaign.imagePath) {
        const mediaUrl = await getSignedMediaUrl(campaign.imagePath);
        if (!mediaUrl) {
          result = { success: false, skipped: false };
          failureReason = "Falha ao gerar URL do anexo da campanha";
        } else {
          // Imagem ou documento (PDF, Word, Excel): o tipo e o nome vêm do que foi anexado.
          const media = broadcastMediaFile(campaign);
          result = await sendWhatsAppMedia(
            recipient.phone,
            mediaUrl,
            media.mimeType,
            media.fileName,
            text,
            "broadcast.sent",
            campaign.clinicId
          );
        }
      } else {
        result = await sendWhatsAppMessage(recipient.phone, text, "broadcast.sent", campaign.clinicId);
      }

      await prisma.broadcastRecipient.update({
        where: { id: recipient.id },
        data:
          result.success || result.skipped
            ? {
                status: "SENT",
                sentAt: new Date(),
                variantIndex: mode === "TEMPLATE" ? templateIndex : variant.index,
                // wamid: o status "failed" da Meta chega depois e acha o destinatário por ele.
                ...(result.keyId ? { providerMessageId: result.keyId } : {}),
              }
            : { status: "FAILED", errorMessage: failureReason },
      });

      // Aviso de remarcação em massa (e qualquer futura campanha que precise disso):
      // marca a conversa do destinatário e reabre ela pra voltar a aparecer na fila
      // (ver RESCHEDULE_PENDING_TAG em conversation-tags.ts e computeQueueState).
      const tagOnSend = tagToApplyOnSend(campaign.tagOnSend);
      if (result.success && tagOnSend && contact) {
        const conversation = await prisma.conversation.findFirst({
          where: { clinicId: campaign.clinicId, contactId: contact.id },
        });
        if (conversation) {
          await prisma.conversation.update({
            where: { id: conversation.id },
            data: {
              // Campanha de marketing só marca a conversa (pra acompanhar quem recebeu);
              // não reabre nem joga pro topo da fila — isso é só do aviso de remarcação.
              ...(isMarketing ? {} : { status: "OPEN" as const, lastMessageAt: new Date() }),
              ...(conversation.tags.includes(tagOnSend) ? {} : { tags: { push: tagOnSend } }),
            },
          });
        }
      }
    }

    const remaining = await prisma.broadcastRecipient.count({
      where: { campaignId: campaign.id, status: "PENDING" },
    });
    if (remaining === 0) {
      await prisma.broadcastCampaign.update({ where: { id: campaign.id }, data: { status: "COMPLETED" } });
    }
  }

  return { processed };
}
