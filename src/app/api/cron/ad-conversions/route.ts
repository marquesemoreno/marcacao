import { errorSummary } from "@/lib/safe-error";
import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/request-auth";
import { sendGoogleConversions, sendMetaConversions, syncAdConversions } from "@/lib/ad-conversions-server";
import { refreshStaleMetrics } from "@/lib/ads/ad-accounts-server";

export const maxDuration = 120;

/** De hora em hora (vercel.json): grava agendou/compareceu dos leads que vieram de clique
 * pago (ref: do site) — a tabela ad_conversions é a fila — e manda os novos à Meta e, para
 * quem conectou a conta Google, ao Google Ads pela API. Sem conta Google conectada, o Google
 * busca a planilha (/api/conversions/google-ads). Também atualiza as métricas das contas
 * conectadas (a cada 12 h). Ver src/lib/ad-tracking.ts e src/lib/ads. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const sync = await syncAdConversions();
  let meta: unknown;
  try {
    meta = await sendMetaConversions();
  } catch (error) {
    console.error("Falha ao enviar conversões à Meta:", errorSummary(error));
    meta = { error: "falha" };
  }
  const google = await sendGoogleConversions().catch((error) => {
    console.error("Falha ao enviar conversões ao Google Ads:", errorSummary(error));
    return { error: "falha" };
  });
  const metrics = await refreshStaleMetrics().catch((error) => {
    console.error("Falha ao atualizar métricas de anúncio:", errorSummary(error));
    return { error: "falha" };
  });
  return NextResponse.json({ sync, meta, google, metrics });
}
