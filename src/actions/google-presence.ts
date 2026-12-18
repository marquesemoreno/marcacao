"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireClinicPermission } from "@/lib/session";
import { errorSummary } from "@/lib/safe-error";
import { createMemoryRateLimit } from "@/lib/memory-rate-limit";
import { fetchPresence, findPlaceCandidates, isValidPlaceId, presenceSummary, type PlaceCandidate, type Presence } from "@/lib/google-places";

/** Presença no Google (/clinic/marketing): gestão e marketing ("relatorios"). A clínica vem
 * sempre da sessão. Sem GOOGLE_PLACES_API_KEY, nada chama o Google.
 *
 * Nota e avaliações não são guardadas em lugar nenhum, nem em cache (regras do Google: só o
 * placeId pode): a leitura acontece no clique. Os avisos voltam como valor, não como exceção,
 * porque o Next esconde o texto de exceções em produção. */

export type GooglePresenceSetup = { suggestedQuery: string; searchTerm: string | null };
type Failure = { ok: false; error: string };

const OFF: Failure = { ok: false, error: "A presença no Google não está ligada nesta instalação." };
const READ_FAILED: Failure = { ok: false, error: "Não foi possível ler o Google agora. Tente mais tarde." };
const TOO_MANY: Failure = { ok: false, error: "Muitas consultas ao Google nesta hora. Tente mais tarde." };

// Freio por instância; o teto de gasto de verdade é a cota diária da chave no Google Cloud.
const limit = createMemoryRateLimit(20, 3_600_000);
const apiKey = () => process.env.GOOGLE_PLACES_API_KEY?.trim() || "";

const loadClinic = (clinicId: string) =>
  prisma.clinic.findUnique({
    where: { id: clinicId },
    select: { tradeName: true, city: true, googlePlace: { select: { placeId: true, searchTerm: true } } },
  });

/** Para montar o cartão, sem chamar o Google. null = desligado, o cartão não aparece. */
export async function getGooglePresenceSetup(): Promise<GooglePresenceSetup | null> {
  const { clinicId } = await requireClinicPermission("relatorios");
  if (!apiKey()) return null;
  const clinic = await loadClinic(clinicId);
  if (!clinic) return null;
  return { suggestedQuery: `${clinic.tradeName} ${clinic.city}`, searchTerm: clinic.googlePlace?.searchTerm ?? null };
}

export async function loadGooglePresence(): Promise<({ ok: true; summary: string } & Presence) | Failure> {
  const { clinicId } = await requireClinicPermission("relatorios");
  if (!apiKey()) return OFF;
  const clinic = await loadClinic(clinicId);
  if (!clinic?.googlePlace) return { ok: false, error: "Escolha primeiro qual é a clínica no Google." };
  if (limit.limited(clinicId)) return TOO_MANY;
  try {
    const { placeId, searchTerm } = clinic.googlePlace;
    const { own, neighbors } = await fetchPresence({ placeId, searchTerm, city: clinic.city }, apiKey());
    return { ok: true, own, neighbors, summary: presenceSummary(own, neighbors) };
  } catch (error) {
    console.error("[presença Google] leitura falhou:", errorSummary(error));
    return READ_FAILED;
  }
}

/** A gestão procura a clínica pelo nome para apontar qual é ela no Maps. */
export async function findClinicOnGoogle(query: string): Promise<{ ok: true; candidates: PlaceCandidate[] } | Failure> {
  const { clinicId } = await requireClinicPermission("relatorios");
  if (!apiKey()) return OFF;
  const q = String(query ?? "").trim();
  if (q.length < 2 || q.length > 120) return { ok: false, error: "Escreva o nome da clínica e a cidade." };
  if (limit.limited(clinicId)) return TOO_MANY;
  try {
    return { ok: true, candidates: await findPlaceCandidates(q, apiKey()) };
  } catch (error) {
    console.error("[presença Google] busca falhou:", errorSummary(error));
    return READ_FAILED;
  }
}

export async function saveClinicGooglePlace(input: { placeId: string; searchTerm: string }): Promise<{ ok: true } | Failure> {
  const { clinicId } = await requireClinicPermission("relatorios");
  const placeId = String(input?.placeId ?? "").trim();
  const searchTerm = String(input?.searchTerm ?? "").replace(/\s+/g, " ").trim();
  if (!isValidPlaceId(placeId)) return { ok: false, error: "Escolha a clínica na lista." };
  if (searchTerm.length < 2 || searchTerm.length > 60) return { ok: false, error: "Diga a especialidade para comparar (ex.: urologista)." };
  await prisma.clinicGooglePlace.upsert({
    where: { clinicId },
    update: { placeId, searchTerm },
    create: { clinicId, placeId, searchTerm },
  });
  revalidatePath("/clinic/marketing");
  return { ok: true };
}
