import "server-only";
import { prisma } from "@/lib/prisma";
import { decryptToken } from "@/lib/token-crypto";
import { AdsApiError, redactSecrets, type CampaignMetric } from "./ads-http";
import { fetchMetaCampaignMetrics } from "./meta-ads";
import { fetchGoogleCampaignMetrics, googleAdsApiVersion, refreshGoogleAccessToken, type GoogleApiAuth } from "./google-ads";

/** Contas de anúncio por clínica: credenciais (sempre decifradas aqui, no servidor),
 * métricas e histórico. A tela nunca recebe token — ver toConnectionView. */

export type AdProvider = "META_ADS" | "GOOGLE_ADS";
export const AD_PROVIDERS: AdProvider[] = ["META_ADS", "GOOGLE_ADS"];

type Conn = {
  id: string;
  clinicId: string;
  provider: string;
  status: string;
  accountId: string;
  accessToken: string | null;
  refreshToken: string | null;
  loginCustomerId: string | null;
};

export function googleAppConfig() {
  const clientId = process.env.GOOGLE_ADS_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET?.trim() || "";
  // Developer token aposentado pelo Google em 09/09/2026 (acesso agora é do projeto do Cloud):
  // opcional, só para conta antiga que ainda o tenha.
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN?.trim() || null;
  return clientId && clientSecret ? { clientId, clientSecret, developerToken } : null;
}

export const tokenHint = (token: string) => `••••${token.slice(-4)}`;

export function errorText(e: unknown): string {
  return redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 300);
}

export async function logAdSync(i: { clinicId: string; provider: AdProvider; kind: string; ok: boolean; count?: number; detail?: string | null }) {
  await prisma.adSyncLog
    .create({ data: { clinicId: i.clinicId, provider: i.provider, kind: i.kind, ok: i.ok, count: i.count ?? 0, detail: i.detail ? i.detail.slice(0, 300) : null } })
    .catch(() => null);
}

/** Erro de token (expirado, revogado): a conexão fica em ERROR até a gestão conectar de novo. */
export async function noteConnectionError(conn: { id: string }, e: unknown) {
  const auth = e instanceof AdsApiError && e.authError;
  await prisma.adAccountConnection.update({
    where: { id: conn.id },
    data: { lastError: errorText(e), ...(auth ? { status: "ERROR" } : {}) },
  });
}

/** Access token do Google (1 h) pedido na hora a partir do refresh token. */
export async function googleApiAuthFor(conn: Conn, fetchImpl?: typeof fetch): Promise<GoogleApiAuth> {
  const app = googleAppConfig();
  if (!app) throw new Error("Google Ads não configurado nesta instalação.");
  if (!conn.refreshToken) throw new Error("Conta Google sem autorização. Conecte de novo.");
  const accessToken = await refreshGoogleAccessToken(
    { refreshToken: decryptToken(conn.refreshToken), clientId: app.clientId, clientSecret: app.clientSecret },
    { fetchImpl },
  ).catch((e) => {
    // invalid_grant = autorização revogada na conta Google.
    throw e instanceof AdsApiError && e.status === 400 ? new AdsApiError(e.message, 401, e.code, false, true) : e;
  });
  return { accessToken, developerToken: app.developerToken, version: googleAdsApiVersion(), loginCustomerId: conn.loginCustomerId };
}

export async function fetchConnectionMetrics(conn: Conn, fetchImpl?: typeof fetch): Promise<CampaignMetric[]> {
  if (conn.provider === "META_ADS") {
    if (!conn.accessToken) throw new Error("Conta sem token.");
    return fetchMetaCampaignMetrics({ accountId: conn.accountId, token: decryptToken(conn.accessToken) }, { fetchImpl });
  }
  const auth = await googleApiAuthFor(conn, fetchImpl);
  return fetchGoogleCampaignMetrics({ ...auth, customerId: conn.accountId }, { fetchImpl });
}

/** Busca as métricas e guarda o resumo na conexão. Não lança: o erro vai para a conexão e o histórico. */
export async function syncConnectionMetrics(conn: Conn, now = new Date()) {
  const provider = conn.provider as AdProvider;
  try {
    const metrics = await fetchConnectionMetrics(conn);
    await prisma.adAccountConnection.update({
      where: { id: conn.id },
      data: { metrics, lastSyncAt: now, lastError: null, status: "ACTIVE" },
    });
    await logAdSync({ clinicId: conn.clinicId, provider, kind: "METRICS", ok: true, count: metrics.length });
    return { ok: true as const, count: metrics.length };
  } catch (e) {
    await noteConnectionError(conn, e);
    await logAdSync({ clinicId: conn.clinicId, provider, kind: "METRICS", ok: false, detail: errorText(e) });
    return { ok: false as const, error: errorText(e) };
  }
}

/** Cron: atualiza as métricas das contas ativas a cada 12 h, no máximo. */
export async function refreshStaleMetrics(now = new Date()) {
  const stale = await prisma.adAccountConnection.findMany({
    where: {
      status: "ACTIVE",
      accountId: { not: "" },
      OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: new Date(now.getTime() - 12 * 3_600_000) } }],
    },
    select: { id: true, clinicId: true, provider: true, status: true, accountId: true, accessToken: true, refreshToken: true, loginCustomerId: true },
    take: 20,
  });
  let ok = 0;
  for (const c of stale) if ((await syncConnectionMetrics(c, now)).ok) ok++;
  return { checked: stale.length, ok };
}
