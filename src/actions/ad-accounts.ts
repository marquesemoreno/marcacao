"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireClinicManager } from "@/lib/session";
import { isDemoClinicCnpj } from "@/lib/demo-clinic";
import { decryptToken, encryptToken } from "@/lib/token-crypto";
import type { CampaignMetric } from "@/lib/ads/ads-http";
import { isValidMetaPixelId, normalizeMetaAdAccountId, verifyMetaConnection } from "@/lib/ads/meta-ads";
import { isValidConversionActionId, normalizeGoogleCustomerId, verifyGoogleCustomer } from "@/lib/ads/google-ads";
import { errorText, googleApiAuthFor, googleAppConfig, logAdSync, syncConnectionMetrics, tokenHint, type AdProvider } from "@/lib/ads/ad-accounts-server";

/** Marketing › Contas de anúncio: só a gestão. A clínica vem sempre da sessão; token entra
 * por aqui, é conferido na plataforma, cifrado e nunca volta para a tela. */

export type AdConnectionView = {
  provider: AdProvider;
  status: string;
  accountId: string;
  accountName: string | null;
  currency: string | null;
  pixelId: string | null;
  loginCustomerId: string | null;
  conversionActionScheduled: string | null;
  conversionActionAttended: string | null;
  tokenHint: string | null;
  onlyWithConsent: boolean;
  lastError: string | null;
  lastSyncAt: string | null;
  metrics: CampaignMetric[];
};

export type AdAccountsView = {
  meta: AdConnectionView | null;
  google: AdConnectionView | null;
  googleConfigured: boolean;
  logs: { id: string; provider: string; kind: string; ok: boolean; count: number; detail: string | null; createdAt: string }[];
};

const PATH = "/clinic/marketing";

/** Aviso para a pessoa. Volta como valor: o Next esconde o texto das exceções em produção.
 * Qualquer outro erro (banco, permissão) continua exceção e a tela mostra um texto genérico. */
class Notice extends Error {}
export type AdActionResult = { ok: true } | { ok: false; error: string };

async function withNotices(fn: () => Promise<void>): Promise<AdActionResult> {
  try {
    await fn();
    return { ok: true };
  } catch (e) {
    if (e instanceof Notice) return { ok: false, error: e.message };
    throw e;
  }
}

function parseProvider(p: unknown): AdProvider {
  if (p === "META_ADS" || p === "GOOGLE_ADS") return p;
  throw new Notice("Plataforma inválida.");
}

async function assertNotDemo(clinicId: string) {
  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { cnpj: true } });
  if (isDemoClinicCnpj(clinic?.cnpj)) throw new Notice("A clínica de demonstração não conecta conta de anúncios real.");
}

export async function getAdAccountsView(): Promise<AdAccountsView> {
  const { clinicId } = await requireClinicManager();
  const [rows, logs] = await Promise.all([
    prisma.adAccountConnection.findMany({
      where: { clinicId },
      // Sem accessToken/refreshToken: a tela não precisa e não recebe.
      select: {
        provider: true,
        status: true,
        accountId: true,
        accountName: true,
        currency: true,
        pixelId: true,
        loginCustomerId: true,
        conversionActionScheduled: true,
        conversionActionAttended: true,
        tokenHint: true,
        onlyWithConsent: true,
        lastError: true,
        lastSyncAt: true,
        metrics: true,
      },
    }),
    prisma.adSyncLog.findMany({ where: { clinicId }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  const view = (provider: AdProvider): AdConnectionView | null => {
    const r = rows.find((x) => x.provider === provider);
    if (!r) return null;
    return {
      provider,
      status: r.status,
      accountId: r.accountId,
      accountName: r.accountName,
      currency: r.currency,
      pixelId: r.pixelId,
      loginCustomerId: r.loginCustomerId,
      conversionActionScheduled: r.conversionActionScheduled,
      conversionActionAttended: r.conversionActionAttended,
      tokenHint: r.tokenHint,
      onlyWithConsent: r.onlyWithConsent,
      lastError: r.lastError,
      lastSyncAt: r.lastSyncAt?.toISOString() ?? null,
      metrics: Array.isArray(r.metrics) ? (r.metrics as CampaignMetric[]) : [],
    };
  };
  return {
    meta: view("META_ADS"),
    google: view("GOOGLE_ADS"),
    googleConfigured: !!googleAppConfig(),
    logs: logs.map((l) => ({ id: l.id, provider: l.provider, kind: l.kind, ok: l.ok, count: l.count, detail: l.detail, createdAt: l.createdAt.toISOString() })),
  };
}

/** Meta: token de usuário do sistema (Gerenciador de Negócios da clínica) colado pela gestão. */
export async function connectMetaAds(input: { accountId: string; pixelId: string; token: string }): Promise<AdActionResult> {
  const { clinicId, userId } = await requireClinicManager();
  return withNotices(async () => {
    await assertNotDemo(clinicId);
    const accountId = normalizeMetaAdAccountId(String(input.accountId ?? ""));
    const pixelId = String(input.pixelId ?? "").trim();
    const token = String(input.token ?? "").trim();
    if (!accountId) throw new Notice("ID da conta de anúncios inválido (só números, com ou sem act_).");
    if (!isValidMetaPixelId(pixelId)) throw new Notice("ID do pixel / conjunto de dados inválido (só números).");
    if (token.length < 20 || token.length > 1000 || /\s/.test(token)) throw new Notice("Cole o token de acesso completo, sem espaços.");

    let info;
    try {
      info = await verifyMetaConnection({ accountId, pixelId, token });
    } catch (e) {
      await logAdSync({ clinicId, provider: "META_ADS", kind: "CONNECT", ok: false, detail: errorText(e) });
      throw new Notice(`A Meta recusou: ${errorText(e)}`);
    }
    const data = {
      accountId,
      pixelId,
      accountName: info.accountName,
      currency: info.currency || null,
      accessToken: encryptToken(token),
      tokenHint: tokenHint(token),
      status: "ACTIVE",
      lastError: null,
      connectedByUserId: userId,
    };
    const conn = await prisma.adAccountConnection.upsert({
      where: { clinicId_provider: { clinicId, provider: "META_ADS" } },
      update: data,
      create: { clinicId, provider: "META_ADS", ...data },
    });
    await logAdSync({ clinicId, provider: "META_ADS", kind: "CONNECT", ok: true, detail: info.accountName });
    await syncConnectionMetrics({ ...conn, accountId, accessToken: data.accessToken, refreshToken: null, loginCustomerId: null, status: "ACTIVE" });
    revalidatePath(PATH);
  });
}

/** Google: depois do OAuth (/api/ads/google/connect), a gestão diz qual conta e quais ações de conversão. */
export async function saveGoogleAdsAccount(input: { customerId: string; loginCustomerId: string; scheduledActionId: string; attendedActionId: string }): Promise<AdActionResult> {
  const { clinicId } = await requireClinicManager();
  return withNotices(async () => {
    const conn = await prisma.adAccountConnection.findUnique({ where: { clinicId_provider: { clinicId, provider: "GOOGLE_ADS" } } });
    if (!conn?.refreshToken) throw new Notice("Conecte a conta Google primeiro.");
    const customerId = normalizeGoogleCustomerId(String(input.customerId ?? ""));
    if (!customerId) throw new Notice("ID do cliente inválido (10 dígitos, ex.: 123-456-7890).");
    const loginRaw = String(input.loginCustomerId ?? "").trim();
    const loginCustomerId = loginRaw ? normalizeGoogleCustomerId(loginRaw) : null;
    if (loginRaw && !loginCustomerId) throw new Notice("ID da conta administradora inválido (10 dígitos).");
    const action = (v: unknown) => {
      const s = String(v ?? "").trim();
      if (!s) return null;
      if (!isValidConversionActionId(s)) throw new Notice("ID da ação de conversão inválido (só números).");
      return s;
    };
    const scheduled = action(input.scheduledActionId);
    const attended = action(input.attendedActionId);

    let info;
    try {
      const auth = await googleApiAuthFor({ ...conn, loginCustomerId });
      info = await verifyGoogleCustomer({ ...auth, customerId });
    } catch (e) {
      await logAdSync({ clinicId, provider: "GOOGLE_ADS", kind: "CONNECT", ok: false, detail: errorText(e) });
      throw new Notice(`O Google recusou: ${errorText(e)}`);
    }
    const updated = await prisma.adAccountConnection.update({
      where: { id: conn.id },
      data: {
        accountId: customerId,
        loginCustomerId,
        accountName: info.accountName,
        currency: info.currency || null,
        conversionActionScheduled: scheduled,
        conversionActionAttended: attended,
        status: "ACTIVE",
        lastError: null,
      },
    });
    await logAdSync({ clinicId, provider: "GOOGLE_ADS", kind: "CONNECT", ok: true, detail: info.accountName });
    await syncConnectionMetrics({ ...conn, ...updated, accountId: customerId, loginCustomerId, status: "ACTIVE" });
    revalidatePath(PATH);
  });
}

export async function setAdConsentMode(provider: AdProvider, onlyWithConsent: boolean): Promise<AdActionResult> {
  const { clinicId } = await requireClinicManager();
  return withNotices(async () => {
    const p = parseProvider(provider);
    await prisma.adAccountConnection.update({
      where: { clinicId_provider: { clinicId, provider: p } },
      data: { onlyWithConsent: onlyWithConsent === true },
    });
    revalidatePath(PATH);
  });
}

export async function refreshAdMetrics(provider: AdProvider): Promise<AdActionResult> {
  const { clinicId } = await requireClinicManager();
  return withNotices(async () => {
    const p = parseProvider(provider);
    const conn = await prisma.adAccountConnection.findUnique({ where: { clinicId_provider: { clinicId, provider: p } } });
    if (!conn || !conn.accountId) throw new Notice("Conta não conectada.");
    const r = await syncConnectionMetrics(conn);
    revalidatePath(PATH);
    if (!r.ok) throw new Notice(r.error);
  });
}

export async function disconnectAdAccount(provider: AdProvider): Promise<AdActionResult> {
  const { clinicId } = await requireClinicManager();
  return withNotices(async () => {
    const p = parseProvider(provider);
    const conn = await prisma.adAccountConnection.findUnique({ where: { clinicId_provider: { clinicId, provider: p } } });
    // Google: revoga a autorização também do lado do Google (melhor esforço).
    if (p === "GOOGLE_ADS" && conn?.refreshToken) {
      await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: decryptToken(conn.refreshToken) }).toString(),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
    }
    await prisma.adAccountConnection.deleteMany({ where: { clinicId, provider: p } });
    await logAdSync({ clinicId, provider: p, kind: "DISCONNECT", ok: true });
    revalidatePath(PATH);
  });
}
