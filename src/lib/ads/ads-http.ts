/** HTTP comum às APIs de anúncio (Meta Graph / Google Ads): tempo-limite, novas tentativas
 * com espera crescente em 429, 5xx e nos códigos de limite da Meta, e erro sem token. */

/** Códigos de limite de uso da Meta (Graph/Marketing API): vale esperar e repetir. */
const META_RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80000, 80003, 80004, 80014]);
/** 190 = token inválido/expirado; 102 = sessão; 200/10 = permissão. */
const META_AUTH_CODES = new Set([190, 102]);

/** Linha de métrica por campanha (últimos 30 dias). `cost` na moeda da conta. */
export type CampaignMetric = { id: string; name: string; impressions: number; clicks: number; cost: number };

export class AdsApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null,
    readonly retryable: boolean,
    readonly authError: boolean,
  ) {
    super(message);
    this.name = "AdsApiError";
  }
}

/** Nada de token em log, banco ou tela. */
export function redactSecrets(text: string): string {
  return text
    .replace(/(access_token|refresh_token|client_secret|developer-token)=([^&\s"]+)/gi, "$1=***")
    .replace(/Bearer\s+[A-Za-z0-9._\-~+/]+=*/g, "Bearer ***")
    .replace(/\bEAA[A-Za-z0-9]{6,}/g, "EAA***")
    .replace(/\bya29\.[A-Za-z0-9._\-]+/g, "ya29.***")
    .replace(/\b1\/\/[A-Za-z0-9._\-]{10,}/g, "1//***");
}

type Opts = { fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; retries?: number; timeoutMs?: number };

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function describeError(body: unknown, status: number): { message: string; code: number | null } {
  const b = body as { error?: { message?: unknown; code?: unknown; status?: unknown; details?: unknown } } | null;
  const e = b?.error;
  // Google Ads: o motivo útil vem em details[].errors[].message.
  const gDetail = Array.isArray(e?.details)
    ? (e!.details as { errors?: { message?: string }[] }[]).flatMap((d) => d.errors ?? []).map((x) => x.message).filter(Boolean)[0]
    : undefined;
  const message = String(gDetail ?? e?.message ?? `HTTP ${status}`);
  const code = typeof e?.code === "number" ? e.code : null;
  return { message: redactSecrets(message).slice(0, 300), code };
}

export async function adsFetchJson<T = unknown>(url: string, init: RequestInit, opts: Opts = {}): Promise<T> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;
  const retries = opts.retries ?? 2;
  let last: AdsApiError | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(1000 * 2 ** (attempt - 1));
    let res: Response;
    try {
      res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000) });
    } catch (e) {
      last = new AdsApiError(redactSecrets(e instanceof Error ? e.message : String(e)), 0, null, true, false);
      continue;
    }
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (res.ok) return body as T;
    const { message, code } = describeError(body, res.status);
    const retryable = res.status === 429 || res.status >= 500 || (code !== null && META_RATE_LIMIT_CODES.has(code));
    const authError = res.status === 401 || (code !== null && META_AUTH_CODES.has(code));
    last = new AdsApiError(message, res.status, code, retryable, authError);
    if (!retryable) throw last;
  }
  throw last!;
}
