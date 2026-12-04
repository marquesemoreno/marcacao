/**
 * Funil de prospecção pelo Google Maps (Admin › Prospecção, dez/2026). Porta para TypeScript
 * do funil da skill prospecta-maps do MazyOS (licenciada para a TIVDC). A busca no Maps roda no
 * PC (MazyOS Scraper ou /tivdc-prospecta-maps no Claude Code); aqui entra a planilha.
 *
 * Nada é enviado daqui: o painel só filtra, escreve a primeira mensagem e guarda o lead.
 */

export type ProspectReview = { name: string; rating: number; text: string };

export type Prospect = {
  title: string;
  category: string;
  phone: string;
  website: string;
  rating: number;
  reviews: number;
  address: string;
  neighborhood: string;
  city: string;
  status: string;
  link: string;
  placeId: string;
  thumbnail: string;
  images: string[];
  userReviews: ProspectReview[];
};

export type FunnelOptions = {
  /** Palavras do nicho separadas por | (sem acento), testadas na categoria e no nome. */
  niche?: string;
  city?: string;
  minRating?: number;
  minReviews?: number;
  requireMobile?: boolean;
  requireNoSite?: boolean;
  /** Telefones (DDD + número, sem 55) que já são lead: saem do funil. */
  contactedPhones?: Set<string>;
};

export type FunnelResult = {
  stages: [string, number][];
  /** Do nicho, quantas já têm site próprio (argumento de venda). */
  withSite: number;
  nicheTotal: number;
  candidates: (Prospect & { mobile: boolean })[];
};

export const norm = (s: string) =>
  String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Telefone sem o 55: DDD + número. */
export function phoneBR(phone: string): string {
  let d = String(phone || "").replace(/\D/g, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  return d;
}

/** Celular BR (DDD + 9 + 8 dígitos): só ele recebe WhatsApp. */
export const isMobile = (phone: string) => {
  const d = phoneBR(phone);
  return d.length === 11 && d[2] === "9";
};

const SOCIAL = /instagram\.com|facebook\.com|fb\.com|linktr\.ee|wa\.me|whatsapp\.com|tiktok\.com|bio\.site|linkme|beacons\.ai|linkbio/i;
const hasOwnSite = (p: Prospect) => Boolean(p.website) && !SOCIAL.test(p.website);

function parseRows(text: string): Record<string, string>[] {
  const clean = text.replace(/^﻿/, "");
  const top = clean.slice(0, clean.indexOf("\n") + 1 || clean.length);
  const sep = (top.match(/;/g) || []).length > (top.match(/,/g) || []).length ? ";" : ",";
  const lines: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      lines.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") field += c;
  }
  if (field || row.length) {
    row.push(field);
    lines.push(row);
  }
  const head = (lines.shift() ?? []).map((h) => norm(h).trim());
  return lines.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] || ""])));
}

// Nomes de coluna aceitos: primeiro os do scraper, depois os de outras ferramentas (sem acento).
const COLUMNS: Record<string, string[]> = {
  title: ["title", "empresa", "nome", "name", "razao social", "nome da empresa"],
  category: ["category", "categoria", "ramo", "segmento", "type"],
  phone: ["phone", "telefone", "whatsapp", "celular", "fone", "phone_number", "contato"],
  website: ["website", "site", "url do site", "web"],
  rating: ["review_rating", "nota", "rating", "avaliacao", "stars"],
  reviews: ["review_count", "avaliacoes", "reviews", "qtd avaliacoes", "reviewscount"],
  address: ["address", "endereco", "full_address"],
  neighborhood: ["bairro", "neighborhood"],
  city: ["cidade", "city", "municipio"],
  link: ["link", "google maps", "maps", "url", "googlemapsurl"],
};
const pick = (r: Record<string, string>, key: string) => {
  for (const c of COLUMNS[key]) if (r[c]) return r[c];
  return "";
};
const tryJson = (s: string): unknown => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};
const num = (s: string) => Number(String(s).replace(",", ".")) || 0;

export function parseProspectCsv(text: string): Prospect[] {
  return parseRows(text)
    .map((r) => {
      const addr = (tryJson(r.complete_address) as Record<string, string> | null) ?? {};
      const images = tryJson(r.images);
      const reviews = tryJson(r.user_reviews);
      return {
        title: pick(r, "title").replace(/^[^\p{L}\p{N}]+/u, "").trim(),
        category: pick(r, "category"),
        phone: pick(r, "phone"),
        website: pick(r, "website"),
        rating: num(pick(r, "rating")),
        reviews: num(pick(r, "reviews")),
        address: pick(r, "address"),
        neighborhood: addr.borough || pick(r, "neighborhood"),
        city: addr.city || pick(r, "city"),
        status: r.status || "",
        link: pick(r, "link"),
        placeId: r.place_id || r.cid || "",
        thumbnail: r.thumbnail || "",
        images: Array.isArray(images) ? images.map((i: { image?: string }) => i?.image).filter((x): x is string => typeof x === "string") : [],
        userReviews: Array.isArray(reviews)
          ? reviews
              .map((x: { Name?: string; Rating?: number; Description?: string }) => ({ name: x?.Name ?? "", rating: Number(x?.Rating) || 0, text: x?.Description ?? "" }))
              .filter((x) => x.text)
          : [],
      };
    })
    .filter((p) => p.title);
}

export function runProspectFunnel(all: Prospect[], o: FunnelOptions = {}): FunnelResult {
  const minRating = o.minRating ?? 4;
  const minReviews = o.minReviews ?? 15;
  const niche = o.niche?.trim() ? new RegExp(norm(o.niche.trim()), "i") : null;
  const city = o.city?.trim() ? norm(o.city.trim()) : null;

  const seen = new Set<string>();
  const unique = all.filter((p) => {
    const k = p.placeId || norm(p.title) + phoneBR(p.phone);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const inNiche = (p: Prospect) => !niche || niche.test(norm(`${p.category} ${p.title}`));

  const stages: [string, number][] = [["Encontradas (sem duplicadas)", unique.length]];
  let list = unique;
  const stage = (name: string, keep: (p: Prospect) => boolean) => {
    list = list.filter(keep);
    stages.push([name, list.length]);
  };

  if (niche) stage("Do nicho", inNiche);
  stage("Abertas", (p) => !/fechad|closed/i.test(p.status));
  stage('Sem "filial" no nome', (p) => !/\bfilial\b/.test(norm(p.title)));
  if (list.some((p) => p.rating)) {
    stage(`Nota acima de ${String(minRating).replace(".", ",")}`, (p) => p.rating > minRating);
    stage(`${minReviews} ou mais avaliações`, (p) => p.reviews >= minReviews);
  }
  if (o.requireNoSite !== false) stage("Sem site na ficha (vazio ou só rede social)", (p) => !hasOwnSite(p));
  if (o.requireMobile !== false) stage("Com celular na ficha (WhatsApp)", (p) => isMobile(p.phone));
  if (city)
    stage(`Em ${o.city}`, (p) => {
      const c = norm(p.city);
      return c ? c.includes(city) || city.includes(c) : norm(p.address).includes(city);
    });
  if (o.contactedPhones?.size) stage("Ainda não estão nos Leads", (p) => !o.contactedPhones!.has(phoneBR(p.phone)));

  return {
    stages,
    nicheTotal: unique.filter(inNiche).length,
    withSite: unique.filter((p) => inNiche(p) && hasOwnSite(p)).length,
    candidates: [...list].sort((a, b) => b.reviews - a.reviews).map((p) => ({ ...p, mobile: isMobile(p.phone) })),
  };
}

/** Primeira mensagem no modo "pergunta" (só texto, sem link: número desconhecido com imagem e
 * link tem cara de golpe). Um fato que o dono confere em 30 segundos + uma pergunta. */
export function firstMessage(p: Prospect, sender: string): string {
  const fact =
    p.rating && p.reviews
      ? `com nota ${String(p.rating).replace(".", ",")} em ${p.reviews} avaliações${hasOwnSite(p) ? "" : ", mas sem site"}`
      : p.website
        ? "só com rede social no lugar do site"
        : "sem site";
  return `Oi, aqui é o ${sender}. Vi a ${p.title} no Google ${fact}. Como chega cliente novo pra vocês hoje: mais por indicação ou pelo Google também?`;
}
