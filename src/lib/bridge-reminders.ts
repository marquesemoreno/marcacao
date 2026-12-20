import { reminderRecipient, guardianReminderIntro } from "@/lib/reminder-recipient";
import { cloudReminderSetup, cloudSendTemplate } from "@/lib/whatsapp-cloud-send";
import { reminderTemplateParams } from "@/lib/reminder-template";
import { wrongNumberCheckLine } from "@/lib/appointment-reply";
import { WRONG_NUMBER_TAG } from "@/lib/conversation-tags";
import "server-only";
import { prisma } from "@/lib/prisma";
import { formatToWhatsAppNumber, sendWhatsAppMessage, sendWhatsAppMedia } from "@/lib/whatsapp";
import { fetchBridgeDailyAgenda } from "@/lib/hospital-bridge";
import { agendaForReminders } from "@/lib/bridge-agenda-snapshot";
import { buildBridgeReminderMessage, buildUrolaserLaraReminderMessage, nextReminderTargetDate } from "@/lib/bridge-reminder";
import { getBaseUrl } from "@/lib/format";
import { formLinkForReminder } from "@/lib/patient-form-server";
import { isWithinReminderWindow, shouldSendReminder } from "@/lib/automated-pacing";
import { isMarketingGapElapsed } from "@/lib/broadcast-schedule";
import { lastAutomatedSend, marketingCampaignReady } from "@/lib/automated-pacing-server";
import { buildSecondReminderMessage, secondReminderDue } from "@/lib/second-reminder";
import { getClinicClosedDays } from "@/lib/clinic-closures-server";

/** Imagem da "Lara" (mascote/atendente virtual da Urolaser, ver buildUrolaserLaraReminderMessage)
 * servida como asset estático — permanente e sem custo de Storage, ao contrário de um
 * upload no bucket privado do Supabase (que exigiria gerar signed URL a cada envio). */
const UROLASER_LARA_IMAGE_PATH = "/urolaser-lara-lembrete.jpg";

// Mesmo intervalo do disparo em massa (ver src/lib/broadcast.ts) — espaça os
// envios como se fosse uma atendente mandando na mão, um por um, em vez de uma
// rajada automatizada. Reduz o risco de o número ser marcado por spam.
function randomDelayMs(): number {
  return 1500 + Math.floor(Math.random() * 1500);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** "AAAA-MM-DD" -> "DD/MM/AAAA" só com manipulação de string — nunca via
 * `Date`, pra não repetir o mesmo bug de fuso horário já corrigido no bridge
 * (ver EXTRACT em vez de Date no index.js da Urolaser). */
function formatIsoDateToBr(iso: string): string {
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

/** Dispara o lembrete D-1 automático pra clínicas com integração hospitalar
 * ativa, puxando a agenda direto do Firebird (via bridge) — cobre também
 * agendamentos marcados direto na recepção, não só os feitos pelo WhatsApp
 * (esses últimos já tinham lembrete manual, mas incompleto: ver reminders.ts).
 * Só manda pra quem tem telefone achado no bridge. Idempotente por
 * clínica+agendamento via BridgeReminderLog — chamar de novo não duplica.
 * `clinicId` restringe a uma única clínica (ex: disparo manual adiantado só
 * pra uma, sem mexer nas outras que têm bridge ativo). `dateIso` sobrescreve
 * a data-alvo (default: amanhã, ou o próximo dia útil se a clínica tiver
 * `skipWeekendReminders` — ver nextReminderTargetDate) pra TODAS as clínicas
 * dessa chamada — usado pra disparo manual antecipado (ex: pedir a confirmação
 * de terça numa sexta, por causa de feriado na véspera), por isso ignora
 * skipWeekendReminders: é uma escolha explícita de data, não o cálculo padrão. */
export async function dispatchBridgeReminders(options?: { clinicId?: string; dateIso?: string; max?: number; textOnly?: boolean }) {
  const explicitDate = options?.dateIso
    ? { iso: options.dateIso, formatted: formatIsoDateToBr(options.dateIso) }
    : null;

  const clinics = await prisma.clinic.findMany({
    where: {
      hospitalIntegration: {
        active: true,
        // Pausa por clínica (ex: número restrito pela Meta) — ver remindersPausedUntil.
        OR: [{ remindersPausedUntil: null }, { remindersPausedUntil: { lt: new Date() } }],
      },
      ...(options?.clinicId ? { id: options.clinicId } : {}),
    },
    select: { id: true, tradeName: true, name: true, hospitalIntegration: { select: { skipWeekendReminders: true } } },
  });

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  let attempted = 0;

  for (const clinic of clinics) {
    const { iso: dateIso, formatted: dateFormatted } =
      explicitDate ??
      nextReminderTargetDate(new Date(), clinic.hospitalIntegration?.skipWeekendReminders ?? false, await getClinicClosedDays(clinic.id));
    const agendamentos = await agendaForReminders(clinic.id, dateIso);

    for (const item of agendamentos) {
      const already = await prisma.bridgeReminderLog.findUnique({
        where: { clinicId_bridgeNumero: { clinicId: clinic.id, bridgeNumero: item.numero } },
      });
      if (already) {
        skipped++;
        continue;
      }
      if (options?.max !== undefined && attempted >= options.max) break;

      // Desiste depois de MAX_REMINDER_FAILURES falhas pro mesmo telefone em 24h (número
      // inválido ou WhatsApp bloqueado) — sem isso o mesmo paciente era tentado sem fim.
      const recentFailures = await prisma.message.count({
        where: {
          status: "FAILED",
          direction: "OUTBOUND",
          senderUserId: null,
          createdAt: { gte: new Date(Date.now() - 86_400_000) },
          conversation: { clinicId: clinic.id, contact: { phone: formatToWhatsAppNumber(item.telefone) } },
        },
      });
      if (recentFailures >= MAX_REMINDER_FAILURES) {
        skipped++;
        continue;
      }

      if (attempted > 0) await sleep(randomDelayMs());
      attempted++;

      // Paciente menor de idade com responsável na ficha da clínica → lembrete pro responsável
      // (auditoria de saúde, item 10). A resposta dele cai na conversa do próprio telefone.
      const patientPhone = formatToWhatsAppNumber(item.telefone);
      const profile = await prisma.contactClinicProfile.findFirst({
        where: { clinicId: clinic.id, contact: { phone: patientPhone } },
        select: { birthDate: true, guardianName: true, guardianPhone: true },
      });
      const recipient = reminderRecipient({
        patientPhone,
        birthDate: profile?.birthDate ?? null,
        guardianName: profile?.guardianName ?? null,
        guardianPhone: profile?.guardianPhone ?? null,
      });
      const phone = recipient.toGuardian ? formatToWhatsAppNumber(recipient.phone) : patientPhone;
      // Número marcado como errado por quem atendeu → não insiste até a recepção corrigir.
      const knownConversation = await prisma.conversation.findFirst({
        where: { clinicId: clinic.id, contact: { phone } },
        select: { tags: true, messages: { where: { direction: "INBOUND" }, take: 1, select: { id: true } } },
      });
      if (knownConversation?.tags.includes(WRONG_NUMBER_TAG)) {
        skipped++;
        continue;
      }
      const isUrolaser = (clinic.tradeName || clinic.name).includes("Urolaser");
      const reminderInput = {
        patientName: item.paciente || "Paciente",
        clinicName: clinic.tradeName || clinic.name,
        procedureName: item.procedimento,
        doctorName: item.medico,
        time: item.hora,
        dateFormatted,
      };
      const baseText = isUrolaser
        ? buildUrolaserLaraReminderMessage(reminderInput)
        : buildBridgeReminderMessage(reminderInput);
      const withGuardian = recipient.toGuardian
        ? `${guardianReminderIntro(recipient.guardianFirstName, reminderInput.patientName)}\n\n${baseText}`
        : baseText;
      // Número que nunca falou com a clínica pode ser cadastro antigo/errado — pede pra avisar.
      const baseMessage =
        recipient.toGuardian || knownConversation?.messages.length
          ? withGuardian
          : `${withGuardian}\n\n${wrongNumberCheckLine(reminderInput.patientName)}`;
      // Ficha prévia (jornada do paciente, fase 2): só se a clínica ativou; vai no mesmo
      // lembrete, sem mensagem a mais. O modelo da API oficial é fixo — lá não entra.
      const formLine = await formLinkForReminder({
        clinicId: clinic.id,
        phone,
        appointment: { source: "BRIDGE", externalId: String(item.numero), date: dateIso },
      });
      const messageText = formLine ? `${baseMessage}\n\n${formLine}` : baseMessage;

      // API oficial: lembrete só por modelo aprovado. Conta ativa sem modelo → não envia
      // (fica pra quando configurarem; não consome o paciente).
      const cloudSetup = await cloudReminderSetup(clinic.id);
      if (cloudSetup === "missing") {
        skipped++;
        continue;
      }
      // Urolaser pediu pra recriar a persona "Lara" (atendente virtual deles num
      // sistema anterior) com a imagem/mascote original — as outras clínicas com
      // bridge continuam só com texto (ver buildBridgeReminderMessage).
      const result = cloudSetup
        ? await cloudSendTemplate(
            cloudSetup.account,
            phone,
            { name: cloudSetup.name, language: cloudSetup.language, bodyParams: reminderTemplateParams(reminderInput) },
            "appointment.bridge_reminder_d1"
          )
        : isUrolaser && !options?.textOnly
        ? await sendWhatsAppMedia(
            phone,
            `${getBaseUrl()}${UROLASER_LARA_IMAGE_PATH}`,
            "image/jpeg",
            "lara.jpg",
            messageText,
            "appointment.bridge_reminder_d1",
            clinic.id
          )
        : await sendWhatsAppMessage(phone, messageText, "appointment.bridge_reminder_d1", clinic.id);

      // Espelha no chat independente do resultado — se falhar, a atendente já vê
      // "Falha ao enviar" no inbox e pode reenviar por lá (ver resendMessage).
      let contact = await prisma.contact.findUnique({ where: { phone } });
      if (!contact) {
        contact = await prisma.contact.create({
          data: { name: recipient.toGuardian ? recipient.guardianFirstName ?? "Responsável" : item.paciente || "Paciente", phone },
        });
      }
      let conversation = await prisma.conversation.findFirst({ where: { clinicId: clinic.id, contactId: contact.id } });
      if (!conversation) {
        conversation = await prisma.conversation.create({
          data: { clinicId: clinic.id, contactId: contact.id, status: "OPEN", lastMessageAt: new Date(), tags: ["⚡ Prioritário", "✅ Agendado"] },
        });
      }
      await prisma.message.create({
        data: {
          conversationId: conversation.id,
          direction: "OUTBOUND",
          type: "TEXT",
          content: messageText,
          status: result.success ? "SENT" : "FAILED",
          // wamid: a Meta avisa depois se não entregou (cloud-delivery-failure-server.ts).
          whatsappKeyId: result.keyId,
        },
      });
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { lastMessageAt: new Date(), status: "OPEN" },
      });

      if (result.success) {
        await prisma.bridgeReminderLog.create({ data: { clinicId: clinic.id, bridgeNumero: item.numero, phone } });
        sent++;
      } else {
        failed++;
      }
    }
  }

  return { sent, skipped, failed };
}

const MAX_REMINDER_FAILURES = 2;

/** Chamado a cada minuto (cron broadcast-dispatch): no máximo UM lembrete por clínica,
 * 08–18h, com 4–6 min desde a última mensagem automática da clínica e intercalando com a
 * campanha (ver automated-pacing.ts). Substitui o disparo diário em rajada das 09h. */
export async function dispatchReminderTick(): Promise<{ sent: number }> {
  const now = new Date();
  if (!isWithinReminderWindow(now)) return { sent: 0 };
  const clinics = await prisma.clinic.findMany({
    where: {
      hospitalIntegration: { active: true, OR: [{ remindersPausedUntil: null }, { remindersPausedUntil: { lt: now } }] },
    },
    select: { id: true },
  });
  let sent = 0;
  for (const clinic of clinics) {
    const last = await lastAutomatedSend(clinic.id);
    const ok = shouldSendReminder({
      inWindow: true,
      gapElapsed: isMarketingGapElapsed(last.at, now, Math.random()),
      lastKind: last.kind,
      campaignReady: last.kind === "reminder" ? await marketingCampaignReady(clinic.id, now) : false,
    });
    if (!ok) continue;
    // O 2º lembrete do dia vem primeiro: tem janela curta (X horas antes da consulta),
    // o D-1 pode esperar alguns minutos.
    const second = await dispatchSecondReminders({ clinicId: clinic.id, max: 1, now });
    if (second.sent + second.failed > 0) {
      sent += second.sent;
      continue;
    }
    const result = await dispatchBridgeReminders({ clinicId: clinic.id, max: 1 });
    sent += result.sent;
  }
  return { sent };
}

/** "Hoje" no fuso de Brasília: ISO (AAAA-MM-DD) e DD/MM/AAAA. */
function todayInBrazil(now: Date): { iso: string; formatted: string } {
  const iso = new Date(now.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
  return { iso, formatted: formatIsoDateToBr(iso) };
}

/** 2º lembrete no dia da consulta, só para quem não respondeu ao D-1 (second-reminder.ts).
 * Só clínicas com HospitalIntegration.secondReminderHours preenchido. Vai para o MESMO
 * telefone que recebeu o D-1 (já é o do responsável, no caso de menor). Uma tentativa por
 * agendamento: marca secondSentAt antes de enviar (dois crons ao mesmo tempo não duplicam)
 * e não tenta de novo se falhar — a recepção vê "Falha ao enviar" no Chat. */
export async function dispatchSecondReminders(options: { clinicId: string; max?: number; now?: Date }) {
  const now = options.now ?? new Date();
  let sent = 0;
  let failed = 0;
  const clinic = await prisma.clinic.findFirst({
    where: {
      id: options.clinicId,
      hospitalIntegration: {
        active: true,
        secondReminderHours: { gt: 0 },
        OR: [{ remindersPausedUntil: null }, { remindersPausedUntil: { lt: now } }],
      },
    },
    select: { id: true, tradeName: true, name: true, hospitalIntegration: { select: { secondReminderHours: true } } },
  });
  if (!clinic) return { sent, failed };
  const hoursBefore = clinic.hospitalIntegration?.secondReminderHours ?? null;
  const today = todayInBrazil(now);

  const pendingLogs = await prisma.bridgeReminderLog.findMany({
    where: { clinicId: clinic.id, response: null, secondSentAt: null, phone: { not: null }, sentAt: { gte: new Date(now.getTime() - 4 * 86_400_000) } },
    select: { id: true, bridgeNumero: true, phone: true },
  });
  if (pendingLogs.length === 0) return { sent, failed };
  const logByNumero = new Map(pendingLogs.map((l) => [l.bridgeNumero, l]));

  const agenda = await fetchBridgeDailyAgenda(clinic.id, today.iso);
  const clinicName = clinic.tradeName || clinic.name;
  for (const item of agenda) {
    if (options.max !== undefined && sent + failed >= options.max) break;
    const log = logByNumero.get(item.numero);
    if (!log?.phone) continue;
    if (
      !secondReminderDue({
        now,
        appointmentDateIso: today.iso,
        appointmentTime: item.hora,
        hoursBefore,
        d1Response: null,
        secondSentAt: null,
      })
    ) {
      continue;
    }
    const phone = log.phone;
    const conversation = await prisma.conversation.findFirst({
      where: { clinicId: clinic.id, contact: { phone } },
      select: { id: true, tags: true },
    });
    if (conversation?.tags.includes(WRONG_NUMBER_TAG)) continue;

    // Reserva antes de enviar: se outro cron já pegou este agendamento, count = 0.
    const claimed = await prisma.bridgeReminderLog.updateMany({
      where: { id: log.id, secondSentAt: null, response: null },
      data: { secondSentAt: now },
    });
    if (claimed.count === 0) continue;

    const patientPhone = formatToWhatsAppNumber(item.telefone);
    const profile =
      patientPhone !== phone
        ? await prisma.contactClinicProfile.findFirst({
            where: { clinicId: clinic.id, contact: { phone: patientPhone } },
            select: { birthDate: true, guardianName: true, guardianPhone: true },
          })
        : null;
    const recipient = profile
      ? reminderRecipient({ patientPhone, birthDate: profile.birthDate, guardianName: profile.guardianName, guardianPhone: profile.guardianPhone })
      : null;
    const patientName = item.paciente || "Paciente";
    const time = item.hora ?? "";
    const messageText = buildSecondReminderMessage({
      patientName,
      clinicName,
      time,
      guardianFirstName: recipient?.toGuardian ? recipient.guardianFirstName ?? "tudo bem" : null,
    });

    const cloudSetup = await cloudReminderSetup(clinic.id);
    if (cloudSetup === "missing") {
      // Conta oficial sem modelo: devolve a reserva (não consome o paciente).
      await prisma.bridgeReminderLog.update({ where: { id: log.id }, data: { secondSentAt: null } });
      continue;
    }
    const result = cloudSetup
      ? await cloudSendTemplate(
          cloudSetup.account,
          phone,
          {
            name: cloudSetup.name,
            language: cloudSetup.language,
            bodyParams: reminderTemplateParams({ patientName, dateFormatted: today.formatted, time, doctorName: item.medico }),
          },
          "appointment.bridge_reminder_same_day"
        )
      : await sendWhatsAppMessage(phone, messageText, "appointment.bridge_reminder_same_day", clinic.id);

    if (conversation) {
      await prisma.message.create({
        data: { conversationId: conversation.id, direction: "OUTBOUND", type: "TEXT", content: messageText, status: result.success ? "SENT" : "FAILED", whatsappKeyId: result.keyId },
      });
      await prisma.conversation.update({ where: { id: conversation.id }, data: { lastMessageAt: new Date(), status: "OPEN" } });
    }
    if (result.success) sent++;
    else failed++;
  }
  return { sent, failed };
}
