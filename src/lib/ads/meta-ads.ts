import { META_GRAPH_VERSION } from "@/lib/meta-config";
import { adsFetchJson, type CampaignMetric } from "./ads-http";

/** Meta Marketing API + Conversions API, sem banco: recebe o token já decifrado.
 * Token sempre no cabeçalho (GET) ou no corpo (POST), nunca na URL (fica em log). */

type Opts = { fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void> };

const graph = (path: string) => `https://graph.facebook.com/${META_GRAPH_VERSION}/${path}`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export function normalizeMetaAdAccountId(input: string): string | null {
  const digits = input.trim().replace(/^act_/, "");
  return /^\d{5,20}$/.test(digits) ? `act_${digits}` : null;
}

export function isValidMetaPixelId(input: string): boolean {
  return /^\d{5,20}$/.test(input.trim());
}

/** Confere se o token enxerga a conta de anúncios e o pixel (conjunto de dados). */
export async function verifyMetaConnection(i: { accountId: string; pixelId: string; token: string }, o: Opts = {}) {
  const acc = await adsFetchJson<{ name?: string; currency?: string; account_status?: number }>(
    graph(`${i.accountId}?${new URLSearchParams({ fields: "name,currency,account_status" })}`),
    { headers: auth(i.token) },
    o,
  );
  // 1 = ativa; 2 = desativada; outros (pendente, em análise) ainda deixam ler.
  if (acc.account_status === 2) throw new Error("Essa conta de anúncios está desativada na Meta.");
  const pixel = await adsFetchJson<{ name?: string }>(graph(`${i.pixelId}?fields=name`), { headers: auth(i.token) }, o);
  return { accountName: acc.name ?? i.accountId, currency: acc.currency ?? "", pixelName: pixel.name ?? i.pixelId };
}

/** Impressões, cliques e gasto por campanha nos últimos 30 dias (dado agregado, sem pessoa). */
export async function fetchMetaCampaignMetrics(i: { accountId: string; token: string }, o: Opts = {}): Promise<CampaignMetric[]> {
  const q = new URLSearchParams({
    level: "campaign",
    date_preset: "last_30d",
    fields: "campaign_id,campaign_name,impressions,clicks,spend",
    limit: "200",
  });
  const res = await adsFetchJson<{ data?: Record<string, string>[] }>(graph(`${i.accountId}/insights?${q}`), { headers: auth(i.token) }, o);
  return (res.data ?? []).map((r) => ({
    id: String(r.campaign_id ?? ""),
    name: String(r.campaign_name ?? ""),
    impressions: Number(r.impressions ?? 0) || 0,
    clicks: Number(r.clicks ?? 0) || 0,
    cost: Number(r.spend ?? 0) || 0,
  }));
}

export type MetaServerEvent = {
  event_name: string;
  event_time: number;
  event_id: string;
  action_source: "system_generated";
  user_data: { fbc: string };
};

/** Conversions API: no máximo 1000 eventos por chamada (quem chama já manda menos). */
export async function sendMetaEvents(
  i: { pixelId: string; token: string; events: MetaServerEvent[]; testEventCode?: string | null },
  o: Opts = {},
): Promise<{ received: number }> {
  const body: Record<string, unknown> = { data: i.events };
  if (i.testEventCode) body.test_event_code = i.testEventCode;
  body.access_token = i.token;
  const res = await adsFetchJson<{ events_received?: number }>(
    graph(`${i.pixelId}/events`),
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    o,
  );
  return { received: res.events_received ?? 0 };
}
