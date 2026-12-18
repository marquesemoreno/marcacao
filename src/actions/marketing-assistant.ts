"use server";

import { prisma } from "@/lib/prisma";
import { requireClinicPermission } from "@/lib/session";
import { aiChat, isAiConfigured } from "@/lib/ai-gateway";
import { errorSummary } from "@/lib/safe-error";
import {
  buildMarketingMessages,
  googleAdsCsv,
  parseGoogleAds,
  parseMetaAds,
  type AdBriefing,
  type AdKind,
  type ClinicAdProfile,
  type GoogleCampaign,
  type MetaCampaign,
} from "@/lib/marketing-assistant";

export type MarketingResult =
  | { ok: true; kind: "google"; campaign: GoogleCampaign; csv: string }
  | { ok: true; kind: "meta"; campaign: MetaCampaign }
  | { ok: true; kind: "relatorio"; text: string }
  | { ok: false; error: string };

/** Perfil usado nos anúncios: nome, cidade, especialidades do catálogo e responsável técnico. */
async function clinicAdProfile(clinicId: string): Promise<ClinicAdProfile> {
  const clinic = await prisma.clinic.findUniqueOrThrow({
    where: { id: clinicId },
    select: {
      tradeName: true,
      city: true,
      neighborhood: true,
      technicalDirectorName: true,
      technicalDirectorCrm: true,
      aiAttendantConfig: { select: { bannedTerms: true } },
      clinicProcedures: { select: { procedure: { select: { name: true, specialty: { select: { name: true } } } } }, take: 200 },
    },
  });
  const specialties = new Set<string>();
  for (const cp of clinic.clinicProcedures) specialties.add(cp.procedure.specialty?.name ?? cp.procedure.name);
  return {
    name: clinic.tradeName,
    city: clinic.city,
    neighborhood: clinic.neighborhood,
    specialties: [...specialties].slice(0, 30),
    technicalDirector: clinic.technicalDirectorName
      ? `${clinic.technicalDirectorName}${clinic.technicalDirectorCrm ? ` — ${clinic.technicalDirectorCrm}` : ""}`
      : null,
    bannedTerms: clinic.aiAttendantConfig?.bannedTerms ?? [],
  };
}

/** Assistente de Marketing (/clinic/marketing). Gestão e Marketing ("relatorios"); a
 * recepção não vê. Não grava nada além do consumo de IA (feito pelo ai-gateway). */
export async function generateMarketing(kind: AdKind, briefing: AdBriefing): Promise<MarketingResult> {
  const { clinicId } = await requireClinicPermission("relatorios");
  if (!isAiConfigured()) return { ok: false, error: "A IA não está configurada nesta instalação." };
  if (kind === "relatorio" ? !briefing.reportData?.trim() : !briefing.service?.trim())
    return { ok: false, error: kind === "relatorio" ? "Cole os números exportados das plataformas." : "Diga o que quer anunciar." };

  const profile = await clinicAdProfile(clinicId);
  const json = kind !== "relatorio";
  try {
    const r = await aiChat(
      { feature: "marketing", clinicId, preserveTerms: [profile.name, profile.city, profile.technicalDirector] },
      {
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        messages: buildMarketingMessages(kind, profile, { ...briefing, service: briefing.service.slice(0, 500) }),
        temperature: 0.7,
        ...(json ? { response_format: { type: "json_object" as const } } : {}),
      },
    );
    const content = r.choices[0]?.message?.content ?? "";
    if (kind === "relatorio") return { ok: true, kind, text: content.trim() };
    const parsed = JSON.parse(content) as unknown;
    if (kind === "meta") return { ok: true, kind, campaign: parseMetaAds(parsed, profile) };
    const campaign = parseGoogleAds(parsed, profile.bannedTerms);
    const csv = googleAdsCsv(`${profile.name} — ${briefing.service}`.slice(0, 80), campaign, {
      finalUrl: briefing.landingUrl,
      dailyBudget: briefing.dailyBudget,
    });
    return { ok: true, kind, campaign, csv };
  } catch (e) {
    console.error(JSON.stringify({ event: "marketing_assistant_failed", clinicId, kind, error: errorSummary(e) }));
    return { ok: false, error: "Não foi possível gerar agora. Tente de novo em instantes." };
  }
}
