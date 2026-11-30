"use server";

import { prisma } from "@/lib/prisma";
import { requireClinicManager, requireClinicSession } from "@/lib/session";
import { myItem, requireDoctor } from "@/lib/doctor-session-server";
import { aiChat, aiTranscribe, isAiConfigured } from "@/lib/ai-gateway";
import { recordAudit } from "@/lib/audit-server";
import { errorSummary } from "@/lib/safe-error";
import {
  buildScribeMessages,
  checkScribeChunk,
  formatScribeDraft,
  parseScribeDraft,
  scribeTranscriptProblem,
  type ScribeDraft,
} from "@/lib/consult-scribe";

type Ref = { source: "BRIDGE" | "LOCAL"; externalId: string };

const TRANSCRIBE_PROMPT =
  "Trecho de uma consulta médica no Brasil, conversa entre médico e paciente. Transcreva exatamente o que foi dito, sem completar frases.";

async function scribeEnabled(clinicId: string) {
  const row = await prisma.clinicScribeSettings.findUnique({ where: { clinicId } }).catch(() => null);
  return !!row?.enabled;
}

function refFrom(form: FormData): Ref | null {
  const source = form.get("source");
  const externalId = form.get("externalId");
  if ((source !== "BRIDGE" && source !== "LOCAL") || typeof externalId !== "string" || !externalId) return null;
  return { source, externalId };
}

/** Painel do médico: mostra o rascunho só com a clínica ligada e a IA configurada. */
export async function getScribeAvailable(): Promise<boolean> {
  const { clinicId } = await requireDoctor();
  return isAiConfigured() && (await scribeEnabled(clinicId));
}

/** Transcreve um trecho (~3 min) e descarta o áudio — nada é gravado além do registro de
 * uso. Só para paciente da agenda de hoje do médico logado, com o consentimento marcado. */
export async function scribeTranscribeChunk(form: FormData): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const ref = refFrom(form);
  const index = Number(form.get("index"));
  const audio = form.get("audio");
  if (!ref || !(audio instanceof Blob)) return { ok: false, error: "Pedido inválido." };
  if (form.get("consent") !== "1") return { ok: false, error: "Marque que o paciente autorizou a gravação." };
  const { me, item } = await myItem(ref);
  if (!(await scribeEnabled(me.clinicId))) return { ok: false, error: "O rascunho da consulta está desligado nesta clínica." };

  const bytes = new Uint8Array(await audio.arrayBuffer());
  const check = checkScribeChunk({ bytes, index });
  if (!check.ok) return check;

  if (index === 0) {
    await recordAudit({
      clinicId: me.clinicId,
      userId: me.userId,
      action: "scribe.consent",
      entity: "appointment",
      entityId: `${ref.source}:${ref.externalId}`,
      before: null,
      after: { consentGiven: true, doctor: item.doctor ?? null },
    });
  }
  try {
    const text = await aiTranscribe(
      { feature: "escriba", clinicId: me.clinicId },
      {
        buffer: Buffer.from(bytes),
        filename: `consulta-${index}.${check.extension === "mp4" ? "m4a" : check.extension}`,
        model: process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-4o-transcribe",
        language: "pt",
        prompt: TRANSCRIBE_PROMPT,
      },
    );
    if (text === null && !isAiConfigured()) return { ok: false, error: "IA não configurada." };
    return { ok: true, text: text ?? "" };
  } catch (error) {
    console.error("Falha ao transcrever trecho da consulta:", errorSummary(error));
    return { ok: false, error: "Não foi possível transcrever este trecho. A gravação continua." };
  }
}

/** Organiza a transcrição no rascunho. Devolve o rascunho para o médico revisar e copiar;
 * nada do conteúdo é gravado. */
export async function scribeGenerateDraft(
  ref: Ref,
  transcript: string,
): Promise<{ ok: true; draft: ScribeDraft; text: string } | { ok: false; error: string }> {
  const { me, item } = await myItem(ref);
  if (!(await scribeEnabled(me.clinicId))) return { ok: false, error: "O rascunho da consulta está desligado nesta clínica." };
  const problem = scribeTranscriptProblem(typeof transcript === "string" ? transcript : "");
  if (problem) return { ok: false, error: problem };
  if (!isAiConfigured()) return { ok: false, error: "IA não configurada." };

  try {
    const completion = await aiChat(
      { feature: "escriba", clinicId: me.clinicId, knownNames: [item.patientName], preserveTerms: [me.doctorName, item.doctor] },
      {
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: buildScribeMessages(transcript),
      },
    );
    const draft = parseScribeDraft(completion.choices[0]?.message?.content ?? "{}");
    await recordAudit({
      clinicId: me.clinicId,
      userId: me.userId,
      action: "scribe.draft",
      entity: "appointment",
      entityId: `${ref.source}:${ref.externalId}`,
      before: null,
      after: { transcriptChars: transcript.length },
    });
    return { ok: true, draft, text: formatScribeDraft(draft) };
  } catch (error) {
    console.error("Falha ao gerar rascunho da consulta:", errorSummary(error));
    return { ok: false, error: "Não foi possível gerar o rascunho. A transcrição continua na tela." };
  }
}

/** Gestão: estado do rascunho da consulta e quem pode mudar. */
export async function getScribeSetting() {
  const { clinicId, userId } = await requireClinicSession();
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isManager: true } });
  return { enabled: await scribeEnabled(clinicId), canToggle: !!user?.isManager, aiConfigured: isAiConfigured() };
}

export async function setScribeEnabled(enabled: boolean) {
  const { clinicId, userId } = await requireClinicManager();
  const before = await scribeEnabled(clinicId);
  await prisma.clinicScribeSettings.upsert({ where: { clinicId }, create: { clinicId, enabled }, update: { enabled } });
  await recordAudit({ clinicId, userId, action: "scribe.setting", entity: "clinic", entityId: clinicId, before: { enabled: before }, after: { enabled } });
  return getScribeSetting();
}
