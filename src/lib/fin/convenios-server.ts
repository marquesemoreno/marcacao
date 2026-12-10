import "server-only";
import { fetchBridgeConvenioLots } from "@/lib/hospital-bridge";
import { addDays } from "./open-items";
import { parseBridgeConvenios, summarizeBillingGaps, summarizeConvenios } from "./convenios";

/** Dois anos de lotes: pega os atrasos antigos que ainda não foram pagos. */
const JANELA_DIAS = 730;

/** Convênios pela ponte do sistema da clínica: atraso, glosa e guias não enviadas. */
export async function loadConvenios(clinicId: string, hoje: string, periodo?: { from: string; to: string }) {
  const desde = addDays(hoje, -JANELA_DIAS);
  const r = await fetchBridgeConvenioLots(clinicId, desde).catch(() => null);
  if (!r) return { status: "falhou" as const };
  if (!r.ok) return { status: r.reason === "unavailable" ? ("sem_ponte" as const) : ("falhou" as const) };
  const dados = parseBridgeConvenios(r.data);
  if (!dados) return { status: "falhou" as const };
  return {
    status: "ok" as const,
    desde,
    lotes: summarizeConvenios(dados.lotes, hoje, periodo),
    faturamento: summarizeBillingGaps(dados.guiasSemLote, dados.chegouSemGuia, hoje),
    descartadas: dados.descartadas,
  };
}

export type ConveniosData = Awaited<ReturnType<typeof loadConvenios>>;
