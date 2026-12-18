/** Saúde do rastreamento (Configurações › Conexões), últimos 30 dias: quanto das conversas
 * chegou com origem, cliques pagos do site ligados a conversas e conversões aceitas pelas
 * plataformas. Ideia da tela de saúde do rastreamento do ZapFlow OS (MIT © 2026 Matheus
 * Mongarde). Só contagens — nada de paciente. Puro; as consultas ficam na action. */
import type { ConnectionState } from "./connections";

export type TrackingHealthInput = {
  now: Date;
  /** Conversas de WhatsApp abertas nos últimos 30 dias. */
  conversations: number;
  /** Dessas, quantas com canal conhecido (nem "Não identificado", nem "Indicação / Direto"). */
  withOrigin: number;
  paidClicksMatched: number;
  lastPaidClickAt: Date | null;
  conversions: { metaSent: number; metaFailed: number; metaLastError: string | null; googleSent: number; googleFailed: number; googleLastError: string | null };
  adsConnected: { meta: boolean; google: boolean };
};

export type TrackingHealthItem = { key: "origin" | "paid" | "meta" | "google"; label: string; value: string; state: ConnectionState; hint: string };

const DAY = 86_400_000;

export function trackingHealth(i: TrackingHealthInput): TrackingHealthItem[] {
  const items: TrackingHealthItem[] = [];

  const pct = i.conversations ? Math.round((i.withOrigin / i.conversations) * 100) : 0;
  items.push({
    key: "origin",
    label: "Conversas com origem identificada",
    value: i.conversations ? `${pct}%` : "—",
    state: !i.conversations ? "desligado" : pct >= 60 ? "ok" : pct >= 30 ? "atencao" : "erro",
    hint: !i.conversations
      ? "Nenhuma conversa nova nos últimos 30 dias."
      : `${i.withOrigin} de ${i.conversations} conversas. Para subir, use os links curtos ou os links com código na bio, no Perfil no Google e no site.`,
  });

  const anyAds = i.adsConnected.meta || i.adsConnected.google;
  const stale = !!i.lastPaidClickAt && i.now.getTime() - i.lastPaidClickAt.getTime() > 7 * DAY;
  items.push({
    key: "paid",
    label: "Cliques pagos do site que viraram conversa",
    value: String(i.paidClicksMatched),
    state: !i.paidClicksMatched ? "desligado" : stale && anyAds ? "atencao" : "ok",
    hint: !i.paidClicksMatched
      ? "Nenhum clique de anúncio no site ligado a conversa. Só conta se o site da clínica tiver o rastreamento instalado."
      : `Último em ${i.lastPaidClickAt!.toLocaleDateString("pt-BR")}${stale && anyAds ? " — há mais de 7 dias: confira se os anúncios estão rodando e se o site ainda manda o clique." : "."}`,
  });

  const conv = (key: "meta" | "google", label: string, sent: number, failed: number, lastError: string | null) => {
    items.push({
      key,
      label,
      value: `${sent} aceitas · ${failed} recusadas`,
      state: failed ? "erro" : sent ? "ok" : "desligado",
      hint: failed ? `Último motivo: ${lastError ?? "não informado"}` : sent ? "Agendamentos e comparecimentos chegando à plataforma." : "Nenhuma conversão enviada ainda (precisa de clique pago que agendou).",
    });
  };
  if (i.adsConnected.meta) conv("meta", "Conversões enviadas à Meta", i.conversions.metaSent, i.conversions.metaFailed, i.conversions.metaLastError);
  if (i.adsConnected.google) conv("google", "Conversões enviadas ao Google Ads", i.conversions.googleSent, i.conversions.googleFailed, i.conversions.googleLastError);
  return items;
}
