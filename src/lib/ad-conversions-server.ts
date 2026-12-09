import "server-only";
import { prisma } from "@/lib/prisma";
import { buildMetaEvent } from "@/lib/ad-tracking";
import { computeOutcomes } from "@/lib/lead-outcomes-server";
import { decryptToken } from "@/lib/token-crypto";
import { AdsApiError } from "@/lib/ads/ads-http";
import { sendMetaEvents } from "@/lib/ads/meta-ads";
import { uploadGoogleClickConversions } from "@/lib/ads/google-ads";
import { errorText, googleApiAuthFor, googleAppConfig, logAdSync, noteConnectionError } from "@/lib/ads/ad-accounts-server";

/** Cliques valem 90 dias (janela máxima de importação do Google Ads; depois são apagados). */
export const CLICK_WINDOW_DAYS = 90;
/** A Meta só aceita eventos de até 7 dias atrás. */
const META_MAX_AGE_DAYS = 7;

export type ConversionKind = "SCHEDULED" | "ATTENDED";

/** Nome da conversão no Google Ads (precisa ser IGUAL ao cadastrado lá). Genérico de
 * propósito: nada de especialidade ou procedimento no nome. */
export function googleConversionName(kind: ConversionKind): string {
  return kind === "SCHEDULED"
    ? process.env.GOOGLE_ADS_CONVERSION_SCHEDULED || "Agendamento"
    : process.env.GOOGLE_ADS_CONVERSION_ATTENDED || "Comparecimento";
}

/** Evento padrão da Meta. Comparecimento desligado por padrão (vazio): na categoria de
 * saúde a Meta restringe eventos de fundo de funil — mandamos só "Lead" ao agendar. */
function metaEventName(kind: ConversionKind): string | null {
  const v = kind === "SCHEDULED" ? (process.env.META_CAPI_EVENT_SCHEDULED ?? "Lead") : (process.env.META_CAPI_EVENT_ATTENDED ?? "");
  return v.trim() || null;
}

/** Grava as conversões novas (agendou/compareceu) dos cliques ligados a conversas. */
export async function syncAdConversions(now = new Date()) {
  const clicks = await prisma.adClick.findMany({
    where: { conversationId: { not: null }, createdAt: { gte: new Date(now.getTime() - CLICK_WINDOW_DAYS * 86_400_000) } },
    select: {
      id: true,
      conversions: { select: { kind: true } },
      conversation: {
        select: {
          id: true,
          clinicId: true,
          createdAt: true,
          updatedAt: true,
          funnelStage: true,
          resolutionReason: true,
          resolvedAt: true,
          contact: { select: { phone: true } },
          stageChanges: { where: { toStage: "AGENDADO" }, select: { createdAt: true } },
        },
      },
    },
  });
  const pending = clicks.filter((c) => c.conversation && c.conversions.length < 2);
  const byClinic = new Map<string, typeof pending>();
  for (const c of pending) byClinic.set(c.conversation!.clinicId, [...(byClinic.get(c.conversation!.clinicId) ?? []), c]);

  let created = 0;
  for (const [clinicId, list] of byClinic) {
    const outcomes = await computeOutcomes(
      clinicId,
      list.map(({ conversation: c }) => ({
        id: c!.id,
        createdAt: c!.createdAt,
        updatedAt: c!.updatedAt,
        funnelStage: c!.funnelStage,
        resolutionReason: c!.resolutionReason,
        resolvedAt: c!.resolvedAt,
        phone: c!.contact.phone,
        scheduledStageAt: c!.stageChanges.map((s) => s.createdAt),
      })),
    );
    for (const click of list) {
      const o = outcomes.get(click.conversation!.id);
      const have = new Set(click.conversions.map((x) => x.kind));
      const add: { kind: ConversionKind; at: Date | null }[] = [
        { kind: "SCHEDULED", at: o?.scheduledAt ?? null },
        { kind: "ATTENDED", at: o?.attendedAt ?? null },
      ];
      for (const a of add) {
        if (!a.at || have.has(a.kind)) continue;
        const r = await prisma.adConversion.createMany({
          data: [{ adClickId: click.id, kind: a.kind, occurredAt: a.at > now ? now : a.at }],
          skipDuplicates: true,
        });
        created += r.count;
      }
    }
  }
  return { clicks: clicks.length, created };
}

/** Clínica da conversão + consentimento de marketing do contato nela (para onlyWithConsent). */
const PENDING_SELECT = {
  id: true,
  kind: true,
  occurredAt: true,
  adClick: {
    select: {
      fbclid: true,
      gclid: true,
      createdAt: true,
      conversationId: true,
      conversation: {
        select: {
          clinicId: true,
          contact: { select: { clinicProfiles: { where: { marketingConsentAt: { not: null } }, select: { clinicId: true, marketingConsentAt: true } } } },
        },
      },
    },
  },
} as const;

type Pending = {
  id: string;
  kind: string;
  occurredAt: Date;
  adClick: {
    fbclid: string | null;
    gclid: string | null;
    createdAt: Date;
    conversationId: string | null;
    conversation: { clinicId: string; contact: { clinicProfiles: { clinicId: string; marketingConsentAt: Date | null }[] } } | null;
  };
};

const clinicOf = (p: Pending) => p.adClick.conversation?.clinicId ?? null;
const hasConsent = (p: Pending, clinicId: string) =>
  !!p.adClick.conversation?.contact.clinicProfiles.some((c) => c.clinicId === clinicId && c.marketingConsentAt);

function groupByClinic(list: Pending[]) {
  const m = new Map<string, Pending[]>();
  for (const p of list) {
    const c = clinicOf(p);
    if (c) m.set(c, [...(m.get(c) ?? []), p]);
  }
  return m;
}

/** Manda à Meta (Conversions API) as conversões de cliques com fbclid ainda não enviadas.
 * Cada clínica usa o pixel e o token da conta conectada (Marketing › Contas de anúncio);
 * sem conexão, vale a conta do ambiente (META_CAPI_*, a da Urolaser antes desta tela).
 * Só vão evento, hora, id e fbc — nada do paciente. */
export async function sendMetaConversions(now = new Date(), fetchImpl: typeof fetch = fetch) {
  const pending = (await prisma.adConversion.findMany({
    where: {
      metaSentAt: null,
      metaError: null,
      occurredAt: { gte: new Date(now.getTime() - META_MAX_AGE_DAYS * 86_400_000) },
      adClick: { fbclid: { not: null } },
    },
    select: PENDING_SELECT,
    take: 500,
  })) as Pending[];
  if (pending.length === 0) return { sent: 0 };

  const byClinic = groupByClinic(pending);
  const conns = await prisma.adAccountConnection.findMany({
    where: { provider: "META_ADS", status: "ACTIVE", clinicId: { in: [...byClinic.keys()] } },
    select: { id: true, clinicId: true, pixelId: true, accessToken: true, onlyWithConsent: true },
  });
  const connOf = new Map(conns.map((c) => [c.clinicId, c]));
  const envPixel = process.env.META_CAPI_PIXEL_ID?.trim();
  const envToken = process.env.META_CAPI_ACCESS_TOKEN?.trim();

  let sent = 0;
  const errors: string[] = [];
  for (const [clinicId, list] of byClinic) {
    const conn = connOf.get(clinicId);
    const pixelId = conn?.pixelId ?? envPixel;
    const token = conn?.accessToken ? decryptToken(conn.accessToken) : envToken;
    if (!pixelId || !token) continue;
    const events = list
      .filter((p) => !conn?.onlyWithConsent || hasConsent(p, clinicId))
      .map((p) => {
        const name = metaEventName(p.kind as ConversionKind);
        return name
          ? {
              id: p.id,
              event: buildMetaEvent({
                eventName: name,
                eventId: `${p.adClick.conversationId}:${p.kind}`,
                occurredAt: p.occurredAt,
                fbclid: p.adClick.fbclid!,
                clickedAt: p.adClick.createdAt,
              }),
            }
          : null;
      })
      .filter((e): e is NonNullable<typeof e> => !!e);
    if (events.length === 0) continue;
    const ids = events.map((e) => e.id);
    try {
      await sendMetaEvents({ pixelId, token, events: events.map((e) => e.event), testEventCode: process.env.META_CAPI_TEST_EVENT_CODE }, { fetchImpl });
      await prisma.adConversion.updateMany({ where: { id: { in: ids } }, data: { metaSentAt: now } });
      sent += ids.length;
      if (conn) await logAdSync({ clinicId, provider: "META_ADS", kind: "CONVERSIONS", ok: true, count: ids.length });
    } catch (e) {
      const detail = errorText(e);
      console.error("Meta Conversions API recusou:", detail);
      errors.push(detail);
      if (conn) {
        await noteConnectionError(conn, e);
        await logAdSync({ clinicId, provider: "META_ADS", kind: "CONVERSIONS", ok: false, count: ids.length, detail });
      }
      // Evento recusado (4xx que não é token nem limite): não adianta repetir. Token, limite
      // e 5xx: tenta de novo na próxima hora.
      if (e instanceof AdsApiError && !e.retryable && !e.authError) {
        await prisma.adConversion.updateMany({ where: { id: { in: ids } }, data: { metaError: `${e.status}: ${detail}` } });
      }
    }
  }
  return { sent, ...(errors.length ? { errors: errors.length } : {}) };
}

/** Google Ads pela API (clínicas com conta Google conectada e ações de conversão
 * escolhidas). Quem não conectou continua na planilha /api/conversions/google-ads. */
export async function sendGoogleConversions(now = new Date(), fetchImpl: typeof fetch = fetch) {
  if (!googleAppConfig()) return { sent: 0, skipped: "Google Ads não configurado" };
  const conns = await prisma.adAccountConnection.findMany({
    where: { provider: "GOOGLE_ADS", status: "ACTIVE", accountId: { not: "" } },
    select: {
      id: true,
      clinicId: true,
      provider: true,
      status: true,
      accountId: true,
      accessToken: true,
      refreshToken: true,
      loginCustomerId: true,
      conversionActionScheduled: true,
      conversionActionAttended: true,
      onlyWithConsent: true,
    },
  });
  const ready = conns.filter((c) => c.conversionActionScheduled || c.conversionActionAttended);
  if (ready.length === 0) return { sent: 0 };

  const pending = (await prisma.adConversion.findMany({
    where: {
      googleSentAt: null,
      googleError: null,
      occurredAt: { gte: new Date(now.getTime() - CLICK_WINDOW_DAYS * 86_400_000) },
      adClick: { gclid: { not: null }, conversation: { clinicId: { in: ready.map((c) => c.clinicId) } } },
    },
    select: PENDING_SELECT,
    take: 1000,
  })) as Pending[];
  const byClinic = groupByClinic(pending);

  let sent = 0;
  let failed = 0;
  for (const conn of ready) {
    const actionFor = (kind: string) => (kind === "SCHEDULED" ? conn.conversionActionScheduled : conn.conversionActionAttended);
    const list = (byClinic.get(conn.clinicId) ?? []).filter((p) => actionFor(p.kind) && (!conn.onlyWithConsent || hasConsent(p, conn.clinicId)));
    if (list.length === 0) continue;
    try {
      const auth = await googleApiAuthFor(conn, fetchImpl);
      const results = await uploadGoogleClickConversions(
        {
          ...auth,
          customerId: conn.accountId,
          rows: list.map((p) => ({ gclid: p.adClick.gclid!, conversionActionId: actionFor(p.kind)!, occurredAt: p.occurredAt, orderId: p.id })),
        },
        { fetchImpl },
      );
      const okIds = list.filter((_, i) => results[i]?.ok).map((p) => p.id);
      if (okIds.length) await prisma.adConversion.updateMany({ where: { id: { in: okIds } }, data: { googleSentAt: now } });
      for (const [i, r] of results.entries()) {
        if (!r.ok) await prisma.adConversion.update({ where: { id: list[i].id }, data: { googleError: r.error ?? "recusada" } });
      }
      const bad = results.length - okIds.length;
      sent += okIds.length;
      failed += bad;
      await logAdSync({
        clinicId: conn.clinicId,
        provider: "GOOGLE_ADS",
        kind: "CONVERSIONS",
        ok: bad === 0,
        count: okIds.length,
        detail: bad ? `${bad} recusada(s): ${results.find((r) => !r.ok)?.error ?? ""}` : null,
      });
    } catch (e) {
      console.error("Google Ads recusou o envio:", errorText(e));
      await noteConnectionError(conn, e);
      await logAdSync({ clinicId: conn.clinicId, provider: "GOOGLE_ADS", kind: "CONVERSIONS", ok: false, count: list.length, detail: errorText(e) });
    }
  }
  return { sent, failed };
}
