import { adsFetchJson, type CampaignMetric } from "./ads-http";

/** Google Ads API (REST) + OAuth do Google, sem banco: recebe tokens já decifrados.
 * Versão em GOOGLE_ADS_API_VERSION (o Google desliga versões em ~1 ano: conferir em
 * https://developers.google.com/google-ads/api/docs/sunset-dates). */

type Opts = { fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void> };

export const GOOGLE_ADS_SCOPE = "https://www.googleapis.com/auth/adwords";
export const googleAdsApiVersion = () => process.env.GOOGLE_ADS_API_VERSION?.trim() || "v23";

export function normalizeGoogleCustomerId(input: string): string | null {
  const digits = input.trim().replace(/-/g, "");
  return /^\d{10}$/.test(digits) ? digits : null;
}

export function isValidConversionActionId(input: string): boolean {
  return /^\d{1,20}$/.test(input.trim());
}

/** "aaaa-mm-dd hh:mm:ss-03:00" (America/Bahia, sem horário de verão). */
export function googleConversionDateTime(d: Date): string {
  return new Date(d.getTime() - 3 * 3_600_000).toISOString().replace("T", " ").slice(0, 19) + "-03:00";
}

// ------------------------------------------------------------------ OAuth

export function buildGoogleAuthorizeUrl(i: { clientId: string; redirectUri: string; state: string }): string {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: i.clientId,
    redirect_uri: i.redirectUri,
    response_type: "code",
    scope: GOOGLE_ADS_SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: i.state,
  }).toString();
  return u.toString();
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const form = (o: Record<string, string>) => ({
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(o).toString(),
});

export async function exchangeGoogleCode(i: { code: string; clientId: string; clientSecret: string; redirectUri: string }, o: Opts = {}) {
  const r = await adsFetchJson<{ refresh_token?: string }>(
    TOKEN_URL,
    form({ code: i.code, client_id: i.clientId, client_secret: i.clientSecret, redirect_uri: i.redirectUri, grant_type: "authorization_code" }),
    { ...o, retries: 0 },
  );
  if (!r.refresh_token) throw new Error("O Google não devolveu o refresh token. Remova o acesso do app na conta Google e conecte de novo.");
  return { refreshToken: r.refresh_token };
}

export async function refreshGoogleAccessToken(i: { refreshToken: string; clientId: string; clientSecret: string }, o: Opts = {}): Promise<string> {
  const r = await adsFetchJson<{ access_token?: string }>(
    TOKEN_URL,
    form({ refresh_token: i.refreshToken, client_id: i.clientId, client_secret: i.clientSecret, grant_type: "refresh_token" }),
    o,
  );
  if (!r.access_token) throw new Error("O Google não devolveu o access token.");
  return r.access_token;
}

// ------------------------------------------------------------------ API

export type GoogleApiAuth = { accessToken: string; developerToken: string | null; version: string; loginCustomerId: string | null };

function headers(auth: GoogleApiAuth): Record<string, string> {
  const h: Record<string, string> = {
    Authorization: `Bearer ${auth.accessToken}`,
    "Content-Type": "application/json",
  };
  if (auth.developerToken) h["developer-token"] = auth.developerToken;
  if (auth.loginCustomerId) h["login-customer-id"] = auth.loginCustomerId;
  return h;
}

const base = (a: GoogleApiAuth, customerId: string) => `https://googleads.googleapis.com/${a.version}/customers/${customerId}`;

async function search<T>(a: GoogleApiAuth & { customerId: string }, query: string, o: Opts): Promise<T[]> {
  const r = await adsFetchJson<{ results?: T[] }>(`${base(a, a.customerId)}/googleAds:search`, { method: "POST", headers: headers(a), body: JSON.stringify({ query }) }, o);
  return r.results ?? [];
}

export async function verifyGoogleCustomer(a: GoogleApiAuth & { customerId: string }, o: Opts = {}) {
  const rows = await search<{ customer?: { descriptiveName?: string; currencyCode?: string } }>(
    a,
    "SELECT customer.descriptive_name, customer.currency_code FROM customer LIMIT 1",
    o,
  );
  return { accountName: rows[0]?.customer?.descriptiveName ?? a.customerId, currency: rows[0]?.customer?.currencyCode ?? "" };
}

export async function fetchGoogleCampaignMetrics(a: GoogleApiAuth & { customerId: string }, o: Opts = {}): Promise<CampaignMetric[]> {
  const rows = await search<{ campaign?: { id?: string; name?: string }; metrics?: { impressions?: string; clicks?: string; costMicros?: string } }>(
    a,
    "SELECT campaign.id, campaign.name, metrics.impressions, metrics.clicks, metrics.cost_micros FROM campaign " +
      "WHERE segments.date DURING LAST_30_DAYS AND campaign.status != 'REMOVED' ORDER BY metrics.cost_micros DESC LIMIT 200",
    o,
  );
  return rows.map((r) => ({
    id: String(r.campaign?.id ?? ""),
    name: String(r.campaign?.name ?? ""),
    impressions: Number(r.metrics?.impressions ?? 0) || 0,
    clicks: Number(r.metrics?.clicks ?? 0) || 0,
    cost: Math.round((Number(r.metrics?.costMicros ?? 0) || 0) / 10_000) / 100,
  }));
}

export type GoogleConversionRow = { gclid: string; conversionActionId: string; occurredAt: Date; orderId: string };

/** Conversões offline por gclid. `orderId` evita contar duas vezes a mesma conversão.
 * Com partialFailure, uma linha ruim não derruba as outras: devolve o resultado por linha. */
export async function uploadGoogleClickConversions(
  a: GoogleApiAuth & { customerId: string; rows: GoogleConversionRow[] },
  o: Opts = {},
): Promise<{ ok: boolean; error?: string }[]> {
  const conversions = a.rows.map((r) => ({
    gclid: r.gclid,
    conversionAction: `customers/${a.customerId}/conversionActions/${r.conversionActionId}`,
    conversionDateTime: googleConversionDateTime(r.occurredAt),
    orderId: r.orderId,
  }));
  const res = await adsFetchJson<{
    partialFailureError?: { details?: { errors?: { message?: string; location?: { fieldPathElements?: { fieldName?: string; index?: number }[] } }[] }[] };
  }>(`${base(a, a.customerId)}:uploadClickConversions`, { method: "POST", headers: headers(a), body: JSON.stringify({ conversions, partialFailure: true }) }, o);

  const failed = new Map<number, string>();
  for (const d of res.partialFailureError?.details ?? []) {
    for (const e of d.errors ?? []) {
      const idx = e.location?.fieldPathElements?.find((p) => p.fieldName === "conversions")?.index;
      if (typeof idx === "number" && !failed.has(idx)) failed.set(idx, (e.message ?? "recusada").slice(0, 300));
    }
  }
  return a.rows.map((_, i) => (failed.has(i) ? { ok: false, error: failed.get(i)! } : { ok: true }));
}
