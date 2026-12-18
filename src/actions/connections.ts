"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireClinicManager } from "@/lib/session";
import { decryptToken } from "@/lib/token-crypto";
import { buildConnectionCards, type ConnectionCard, type ConnectionKey } from "@/lib/connections";
import { checkBridge, checkEvolutionWhatsapp, checkInstagram, type CheckResult } from "@/lib/connection-checks";
import { getPhoneNumberInfo } from "@/lib/whatsapp-cloud";
import { isDemoEvolutionUrl } from "@/lib/whatsapp";
import { syncConnectionMetrics } from "@/lib/ads/ad-accounts-server";
import { trackingHealth, type TrackingHealthItem } from "@/lib/tracking-health";
import { DIRECT_CHANNEL, UNKNOWN_CHANNEL } from "@/lib/acquisition";

/** Configurações › Conexões (só gestão). A clínica vem sempre da sessão; a tela recebe só a
 * situação de cada conexão — nunca token, URL da ponte ou dado de paciente. */

const PATH = "/clinic/conexoes";
type HealthKey = "whatsapp" | "instagram" | "bridge";

async function lastHealth(clinicId: string) {
  const keys: HealthKey[] = ["whatsapp", "instagram", "bridge"];
  const logs = await Promise.all(
    keys.map((k) =>
      prisma.webhookLog.findFirst({
        where: { event: "health.state", payload: { path: ["key"], equals: `${k}:${clinicId}` } },
        orderBy: { createdAt: "desc" },
        select: { payload: true },
      }),
    ),
  );
  const health: Partial<Record<HealthKey, { state: "ok" | "suspect" | "down"; detail: string }>> = {};
  logs.forEach((l, i) => {
    const p = l?.payload as { state?: "ok" | "suspect" | "down"; detail?: string } | null;
    if (p?.state) health[keys[i]] = { state: p.state, detail: p.detail ?? "" };
  });
  return health;
}

const lastInbound = (clinicId: string, channel: "WHATSAPP" | "INSTAGRAM") =>
  prisma.message
    .findFirst({
      where: { direction: "INBOUND", conversation: { clinicId, channel } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    })
    .then((m) => m?.createdAt ?? null);

export async function getConnections(): Promise<ConnectionCard[]> {
  const { clinicId } = await requireClinicManager();
  const [cloud, evo, ig, bridge, ads, health, lastWa, lastIg] = await Promise.all([
    prisma.whatsappCloudAccount.findUnique({ where: { clinicId }, select: { active: true, displayPhoneNumber: true } }),
    prisma.whatsappInstance.findUnique({ where: { clinicId }, select: { status: true } }),
    prisma.instagramAccount.findUnique({ where: { clinicId }, select: { active: true, username: true, tokenExpiresAt: true } }),
    prisma.hospitalIntegration.findUnique({ where: { clinicId }, select: { active: true, lastCheckedAt: true, lastCheckOk: true } }),
    prisma.adAccountConnection.findMany({ where: { clinicId }, select: { provider: true, status: true, accountName: true, lastError: true, lastSyncAt: true } }),
    lastHealth(clinicId),
    lastInbound(clinicId, "WHATSAPP"),
    lastInbound(clinicId, "INSTAGRAM"),
  ]);
  return buildConnectionCards({
    now: new Date(),
    whatsapp: cloud?.active ? { mode: "cloud", active: true, phone: cloud.displayPhoneNumber } : evo ? { mode: "evolution", status: evo.status } : null,
    lastInboundWhatsappAt: lastWa,
    instagram: ig,
    lastInboundInstagramAt: lastIg,
    bridge,
    ads: ads.filter((a): a is typeof a & { provider: "META_ADS" | "GOOGLE_ADS" } => a.provider === "META_ADS" || a.provider === "GOOGLE_ADS"),
    health,
    platform: {
      email: !!(process.env.RESEND_API_KEY && process.env.BROADCAST_EMAIL_FROM),
      sms: !!process.env.COMTELE_API_KEY,
    },
  });
}

/** Botão "Testar": confere a conexão agora, na plataforma de origem. */
export async function testConnection(key: ConnectionKey): Promise<CheckResult> {
  const { clinicId } = await requireClinicManager();
  const result = await runTest(clinicId, key);
  revalidatePath(PATH);
  return result;
}

async function runTest(clinicId: string, key: ConnectionKey): Promise<CheckResult> {
  if (key === "whatsapp") {
    const cloud = await prisma.whatsappCloudAccount.findUnique({ where: { clinicId } });
    if (cloud?.active) {
      const r = await getPhoneNumberInfo(cloud.phoneNumberId, decryptToken(cloud.accessToken));
      return r.success ? { healthy: true, detail: "A Meta respondeu: número ativo na API oficial" } : { healthy: false, detail: "A Meta recusou o acesso ao número" };
    }
    const evo = await prisma.whatsappInstance.findUnique({ where: { clinicId }, select: { apiUrl: true } });
    if (!evo) return { healthy: false, detail: "Nenhum número conectado" };
    if (isDemoEvolutionUrl(evo.apiUrl)) return { healthy: true, detail: "Número de demonstração (não envia de verdade)" };
    return checkEvolutionWhatsapp(clinicId);
  }
  if (key === "instagram") {
    const ig = await prisma.instagramAccount.findUnique({ where: { clinicId } });
    if (!ig?.active) return { healthy: false, detail: "Instagram desligado" };
    return checkInstagram(decryptToken(ig.accessToken), ig.tokenExpiresAt);
  }
  if (key === "bridge") {
    const b = await prisma.hospitalIntegration.findUnique({ where: { clinicId } });
    if (!b?.active) return { healthy: false, detail: "Ponte desligada" };
    const r = await checkBridge(b.apiUrl);
    await prisma.hospitalIntegration.update({ where: { clinicId }, data: { lastCheckedAt: new Date(), lastCheckOk: r.healthy } });
    return r;
  }
  if (key === "meta_ads" || key === "google_ads") {
    const provider = key === "meta_ads" ? "META_ADS" : "GOOGLE_ADS";
    const conn = await prisma.adAccountConnection.findUnique({ where: { clinicId_provider: { clinicId, provider } } });
    if (!conn?.accountId) return { healthy: false, detail: "Conta não conectada" };
    const r = await syncConnectionMetrics(conn);
    return r.ok ? { healthy: true, detail: "Gasto das campanhas atualizado agora" } : { healthy: false, detail: r.error };
  }
  return { healthy: false, detail: "Esta conexão é da plataforma — fale com a TIVDC" };
}

/** Saúde do rastreamento, últimos 30 dias (só contagens). */
export async function getTrackingHealth(): Promise<TrackingHealthItem[]> {
  const { clinicId } = await requireClinicManager();
  const now = new Date();
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const conv = { clinicId, channel: "WHATSAPP" as const, createdAt: { gte: since } };
  const ofClinic = { adClick: { conversation: { clinicId } }, createdAt: { gte: since } };
  const [conversations, withOrigin, paidClicksMatched, lastPaid, metaSent, metaFailed, metaErr, googleSent, googleFailed, googleErr, ads] = await Promise.all([
    prisma.conversation.count({ where: conv }),
    prisma.conversation.count({ where: { ...conv, acquisitionChannel: { notIn: [UNKNOWN_CHANNEL, DIRECT_CHANNEL] } } }),
    prisma.adClick.count({ where: { conversation: { clinicId }, matchedAt: { gte: since } } }),
    prisma.adClick.findFirst({ where: { conversation: { clinicId } }, orderBy: { matchedAt: "desc" }, select: { matchedAt: true } }),
    prisma.adConversion.count({ where: { ...ofClinic, metaSentAt: { not: null } } }),
    prisma.adConversion.count({ where: { ...ofClinic, metaSentAt: null, metaError: { not: null } } }),
    prisma.adConversion.findFirst({ where: { ...ofClinic, metaSentAt: null, metaError: { not: null } }, orderBy: { createdAt: "desc" }, select: { metaError: true } }),
    prisma.adConversion.count({ where: { ...ofClinic, googleSentAt: { not: null } } }),
    prisma.adConversion.count({ where: { ...ofClinic, googleSentAt: null, googleError: { not: null } } }),
    prisma.adConversion.findFirst({ where: { ...ofClinic, googleSentAt: null, googleError: { not: null } }, orderBy: { createdAt: "desc" }, select: { googleError: true } }),
    prisma.adAccountConnection.findMany({ where: { clinicId, status: "ACTIVE" }, select: { provider: true } }),
  ]);
  return trackingHealth({
    now,
    conversations,
    withOrigin,
    paidClicksMatched,
    lastPaidClickAt: lastPaid?.matchedAt ?? null,
    conversions: { metaSent, metaFailed, metaLastError: metaErr?.metaError ?? null, googleSent, googleFailed, googleLastError: googleErr?.googleError ?? null },
    adsConnected: { meta: ads.some((a) => a.provider === "META_ADS"), google: ads.some((a) => a.provider === "GOOGLE_ADS") },
  });
}
