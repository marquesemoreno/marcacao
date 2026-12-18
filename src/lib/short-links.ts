/** Link curto rastreado (/r/<slug>): conta o clique e abre o WhatsApp da clínica com o
 * código de campanha que o webhook já lê (`#ig-bio` → acquisition.ts). Serve para o que não
 * tem gclid: bio do Instagram, Perfil no Google, panfleto, cartaz com QR. Ideia do
 * rastreamento do ZapFlow OS (MIT © 2026 Matheus Mongarde), reescrita para o Conecta.
 * Guarda só o contador — nem IP, nem aparelho, nem dado de paciente. Puro e testável. */
import { buildWhatsAppLink } from "./format";

export const SHORT_LINK_SOURCES = [
  { code: "ig", label: "Instagram (bio, stories)", phrase: "Vim pelo Instagram", channel: "Instagram Orgânico" },
  { code: "gmn", label: "Perfil no Google", phrase: "Vim pelo Google", channel: "Google Meu Negócio" },
  { code: "site", label: "Site da clínica", phrase: "Vim pelo site", channel: "Site da Clínica" },
  { code: "fb", label: "Facebook", phrase: "Vim pelo Facebook", channel: "Facebook Orgânico" },
  { code: "gads", label: "Anúncio do Google", phrase: "Vi o anúncio no Google", channel: "Google Ads" },
  { code: "igads", label: "Anúncio do Instagram", phrase: "Vi o anúncio no Instagram", channel: "Instagram Ads" },
  { code: "fbads", label: "Anúncio do Facebook", phrase: "Vi o anúncio no Facebook", channel: "Facebook Ads" },
] as const;
export type ShortLinkSource = (typeof SHORT_LINK_SOURCES)[number]["code"];

export const sourceOf = (code: string) => SHORT_LINK_SOURCES.find((s) => s.code === code);

/** Mesmo alfabeto do ref: do site (sem i, l, o, 0, 1): fácil de ler num cartaz. */
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export function newShortSlug(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

/** "Bio do Instagram" → "bio-do-instagram". */
export function shortLinkCampaign(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

export function shortLinkMessage(source: ShortLinkSource, campaign: string): string {
  const s = sourceOf(source)!;
  return `Olá! ${s.phrase} e quero agendar. #${source}${campaign ? `-${campaign}` : ""}`;
}

export function shortLinkTarget(whatsapp: string, source: ShortLinkSource, campaign: string): string {
  return buildWhatsAppLink(whatsapp, shortLinkMessage(source, campaign));
}

/** Prévia de link (o WhatsApp/Instagram/Facebook busca a página ao colar o link) e robôs não
 * contam como clique. Sem user-agent também não. */
export function isLinkPreviewBot(userAgent: string | null | undefined): boolean {
  if (!userAgent) return true;
  return /bot|crawler|spider|preview|facebookexternalhit|facebookcatalog|whatsapp\/|slackbot|discord|telegram|skype|linkedin|embedly|curl|wget|python-requests|headless/i.test(userAgent);
}

/** Como a campanha fica gravada na conversa (Conversation.acquisitionDetail): "bio-do-ig" → "bio do ig". */
export const shortLinkDetail = (campaign: string) => campaign.replace(/-+/g, " ");
