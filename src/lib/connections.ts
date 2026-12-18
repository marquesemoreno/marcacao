/** Configurações › Conexões: um cartão por serviço ligado à clínica, com a situação de cada um.
 * Ideia da tela Conexões do ZapFlow OS (MIT © 2026 Matheus Mongarde); aqui só mostra e testa:
 * cada conexão continua sendo configurada na tela dela. Puro — as consultas ficam em
 * connections-server.ts. */

export type ConnectionKey = "whatsapp" | "instagram" | "bridge" | "meta_ads" | "google_ads" | "email" | "sms";
export type ConnectionState = "ok" | "atencao" | "erro" | "desligado";
export type ConnectionCard = {
  key: ConnectionKey;
  label: string;
  state: ConnectionState;
  detail: string;
  lastActivityAt: Date | null;
  /** Onde se configura; null = da plataforma (TIVDC). */
  href: string | null;
  testable: boolean;
};

type Health = { state: "ok" | "suspect" | "down"; detail: string };
type Ad = { provider: "META_ADS" | "GOOGLE_ADS"; status: string; accountName: string | null; lastError: string | null; lastSyncAt: Date | null };

export type ConnectionsInput = {
  now: Date;
  whatsapp: { mode: "cloud"; active: boolean; phone: string | null } | { mode: "evolution"; status: "CONNECTED" | "CONNECTING" | "DISCONNECTED" } | null;
  lastInboundWhatsappAt: Date | null;
  instagram: { active: boolean; username: string | null; tokenExpiresAt: Date | null } | null;
  lastInboundInstagramAt: Date | null;
  bridge: { active: boolean; lastCheckedAt: Date | null; lastCheckOk: boolean | null } | null;
  ads: Ad[];
  /** Último estado gravado pela checagem de 15 min (cron health-check), por "whatsapp" | "instagram" | "bridge". */
  health: Partial<Record<"whatsapp" | "instagram" | "bridge", Health>>;
  platform: { email: boolean; sms: boolean };
};

const DAY = 86_400_000;
const fromHealth = (h: Health | undefined): ConnectionState | null => (h?.state === "down" ? "erro" : h?.state === "suspect" ? "atencao" : null);
const off = (detail: string) => ({ state: "desligado" as const, detail, lastActivityAt: null });

function whatsapp(i: ConnectionsInput) {
  const w = i.whatsapp;
  if (!w || (w.mode === "cloud" && !w.active)) return off("Nenhum número conectado");
  const last = i.lastInboundWhatsappAt;
  if (w.mode === "cloud") return { state: "ok" as const, detail: `API oficial da Meta${w.phone ? ` · ${w.phone}` : ""}`, lastActivityAt: last };
  const h = i.health.whatsapp;
  const state = fromHealth(h) ?? (w.status === "CONNECTED" ? "ok" : w.status === "CONNECTING" ? "atencao" : "erro");
  const detail = h && state !== "ok" ? `Aparelho (Evolution) · ${h.detail}` : `Aparelho (Evolution) · ${w.status === "CONNECTED" ? "conectado" : w.status === "CONNECTING" ? "conectando" : "desconectado"}`;
  return { state, detail, lastActivityAt: last };
}

function instagram(i: ConnectionsInput) {
  const g = i.instagram;
  if (!g || !g.active) return off(g ? `@${g.username ?? "?"} desligado no Chat` : "Nenhuma conta conectada");
  const who = `@${g.username ?? "?"}`;
  const h = i.health.instagram;
  const expiring = g.tokenExpiresAt && g.tokenExpiresAt.getTime() - i.now.getTime() < 7 * DAY;
  const state = fromHealth(h) ?? (expiring ? "atencao" : "ok");
  const detail = h && state !== "ok" ? `${who} · ${h.detail}` : expiring ? `${who} · acesso vence em ${g.tokenExpiresAt!.toLocaleDateString("pt-BR")}` : who;
  return { state, detail, lastActivityAt: i.lastInboundInstagramAt };
}

function bridge(i: ConnectionsInput) {
  const b = i.bridge;
  if (!b || !b.active) return off("Agenda do sistema da clínica não ligada");
  const h = i.health.bridge;
  const state = fromHealth(h) ?? (b.lastCheckOk === false ? "erro" : b.lastCheckOk ? "ok" : "atencao");
  const detail = state === "ok" ? "Agenda do sistema da clínica respondendo" : h?.detail ? `Sem resposta · ${h.detail}` : b.lastCheckOk === false ? "A última checagem falhou (o computador da clínica pode estar desligado)" : "Ainda não checada";
  return { state, detail, lastActivityAt: b.lastCheckedAt };
}

function ads(i: ConnectionsInput, provider: Ad["provider"]) {
  const a = i.ads.find((x) => x.provider === provider);
  if (!a) return off("Conta de anúncio não conectada");
  const name = a.accountName ?? "conta conectada";
  if (a.status === "ERROR") return { state: "erro" as const, detail: `${name} · ${a.lastError ?? "a plataforma recusou o acesso"}`, lastActivityAt: a.lastSyncAt };
  if (a.status === "PENDING") return { state: "atencao" as const, detail: "Falta escolher a conta de anúncio", lastActivityAt: a.lastSyncAt };
  const stale = !a.lastSyncAt || i.now.getTime() - a.lastSyncAt.getTime() > 2 * DAY;
  return { state: stale ? ("atencao" as const) : ("ok" as const), detail: stale ? `${name} · gasto não atualizado há mais de 2 dias` : name, lastActivityAt: a.lastSyncAt };
}

export function buildConnectionCards(i: ConnectionsInput): ConnectionCard[] {
  const platform = (on: boolean, what: string) => (on ? { state: "ok" as const, detail: `${what} pela plataforma (TIVDC)`, lastActivityAt: null } : off("Não configurado na plataforma"));
  return [
    { key: "whatsapp", label: "WhatsApp", href: "/clinic/whatsapp", testable: !!i.whatsapp, ...whatsapp(i) },
    { key: "instagram", label: "Instagram Direct", href: "/clinic/instagram", testable: !!i.instagram?.active, ...instagram(i) },
    { key: "bridge", label: "Sistema da clínica (agenda)", href: null, testable: !!i.bridge?.active, ...bridge(i) },
    { key: "meta_ads", label: "Meta Ads", href: "/clinic/marketing", testable: i.ads.some((a) => a.provider === "META_ADS"), ...ads(i, "META_ADS") },
    { key: "google_ads", label: "Google Ads", href: "/clinic/marketing", testable: i.ads.some((a) => a.provider === "GOOGLE_ADS" && a.status !== "PENDING"), ...ads(i, "GOOGLE_ADS") },
    { key: "email", label: "E-mail", href: null, testable: false, ...platform(i.platform.email, "Envio de e-mail") },
    { key: "sms", label: "SMS", href: null, testable: false, ...platform(i.platform.sms, "Envio de SMS") },
  ];
}
