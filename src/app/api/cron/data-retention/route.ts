import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FORM_RETENTION_DAYS } from "@/lib/patient-journey";
import { isCronAuthorized } from "@/lib/request-auth";

/** Retenção (auditoria de saúde, 19/10): o log técnico do WhatsApp (webhook_logs) guarda o
 * payload completo das mensagens dos pacientes — mantém só WEBHOOK_LOG_DAYS dias. As
 * conversas em si (messages) não são tocadas. Tentativas de login erradas: 1 dia.
 * Diário (vercel.json), apaga em lotes pra não estourar o tempo da função. */
const WEBHOOK_LOG_DAYS = 60;
const BATCH = 5000;
const MAX_BATCHES = 40;

export async function GET(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const cutoff = new Date(Date.now() - WEBHOOK_LOG_DAYS * 86_400_000);
  let webhookLogs = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const n = await prisma.$executeRaw`
      DELETE FROM webhook_logs WHERE id IN (
        SELECT id FROM webhook_logs WHERE created_at < ${cutoff} LIMIT ${BATCH}
      )`;
    webhookLogs += n;
    if (n < BATCH) break;
  }
  const loginFailures = await prisma.loginFailure.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 86_400_000) } } });
  // Ficha prévia: decisão do dono (02/11/2026) — respostas apagadas após 1 ano; links
  // vencidos há mais de 30 dias não servem pra nada.
  const formResponses = await prisma.patientFormResponse.deleteMany({
    where: { submittedAt: { lt: new Date(Date.now() - FORM_RETENTION_DAYS * 86_400_000) } },
  });
  const patientTokens = await prisma.patientToken.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 30 * 86_400_000) } } });
  // Histórico de login: 6 meses. Links de "esqueci a senha": apagados 1 dia depois de vencer.
  const loginEvents = await prisma.loginEvent.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 180 * 86_400_000) } } });
  const resetTokens = await prisma.passwordResetToken.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 86_400_000) } } });
  // Cliques de anúncio (gclid/fbclid do site): 90 dias, com ou sem conversa — passou da
  // janela de importação do Google Ads. As conversões caem junto (cascade); a origem da
  // conversa (canal/campanha) fica.
  const adClicks = await prisma.adClick.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 90 * 86_400_000) } } });
  // Histórico das integrações de anúncio (só contagens e erros): 90 dias.
  const adSyncLogs = await prisma.adSyncLog.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 90 * 86_400_000) } } });
  // Ligações pelo WhatsApp (missed-call.ts): 1 ano, como a ficha prévia. Só número e horas.
  const phoneCalls = await prisma.phoneCall.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 365 * 86_400_000) } } });
  // Cópia da agenda da ponte: só serve até o dia da consulta.
  const todayIso = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
  const agendaSnapshots = await prisma.bridgeAgendaSnapshot.deleteMany({ where: { date: { lt: todayIso } } });
  return NextResponse.json({
    agendaSnapshots: agendaSnapshots.count,
    phoneCalls: phoneCalls.count,
    adClicks: adClicks.count,
    adSyncLogs: adSyncLogs.count,
    webhookLogs,
    loginFailures: loginFailures.count,
    formResponses: formResponses.count,
    patientTokens: patientTokens.count,
    loginEvents: loginEvents.count,
    resetTokens: resetTokens.count,
  });
}
