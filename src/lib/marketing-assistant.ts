import { checkClinicalClaim, CLINICAL_CLAIM_LABELS } from "@/lib/clinical-claim-guard";
import { findBannedTerms } from "@/lib/banned-terms";

/**
 * Assistente de Marketing da clínica (dez/2026). Ideia adaptada das skills de Google Ads e de
 * relatório de anúncios do MazyOS (github.com/mazzeoia/MazyOS, sem licença: texto reescrito),
 * para o contexto médico brasileiro.
 *
 * Parte pura: monta o prompt com o perfil da clínica, confere cada texto de anúncio contra
 * regras de publicidade médica e devolve só o que passou (com avisos do que caiu). A chamada
 * à IA fica em src/actions/marketing-assistant.ts, pelo portão LGPD (ai-gateway).
 *
 * As regras abaixo são conservadoras, inspiradas na Resolução CFM 2.336/2023 e no Código de
 * Ética Médica: sem superlativo, sem promessa de resultado, sem gratuidade/desconto/sorteio
 * para captar paciente, sem "antes e depois", com nome e CRM do responsável técnico. Não são
 * parecer jurídico — a clínica revisa antes de publicar.
 */

export type AdKind = "google" | "meta" | "relatorio";

export type ClinicAdProfile = {
  name: string;
  city: string;
  neighborhood: string;
  specialties: string[];
  /** "Dr. Nome — CRM-UF 123" ou null quando a clínica não cadastrou. */
  technicalDirector: string | null;
  /** Termos que a clínica não quer (AiAttendantConfig.bannedTerms, banned-terms.ts). */
  bannedTerms?: string[];
};

export type AdBriefing = {
  /** O que anunciar (consulta, exame, procedimento). */
  service: string;
  audience?: string;
  differentials?: string;
  objective?: "whatsapp" | "ligacao" | "site";
  dailyBudget?: number;
  radiusKm?: number;
  landingUrl?: string;
  /** Só no relatório: números exportados do Google/Meta, colados como texto. */
  reportData?: string;
};

export type GoogleAdGroup = { name: string; keywords: string[]; headlines: string[]; descriptions: string[] };
export type GoogleCampaign = {
  adGroups: GoogleAdGroup[];
  negativeKeywords: string[];
  sitelinks: { text: string; description: string }[];
  warnings: string[];
};
export type MetaVariation = { primaryText: string; headline: string; description: string; cta: string };
export type MetaCampaign = {
  variations: MetaVariation[];
  audience: { ageMin: number | null; ageMax: number | null; interests: string[]; radiusKm: number | null };
  warnings: string[];
};

// Limites das plataformas (caracteres).
const GOOGLE_HEADLINE_MAX = 30;
const GOOGLE_DESCRIPTION_MAX = 90;
const GOOGLE_SITELINK_MAX = 25;
const META_HEADLINE_MAX = 40;
const META_PRIMARY_MAX = 500;

// ------------------------------------------------------------ conferência CFM

const normalize = (t: string) =>
  t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ");

const AD_RULES: { label: string; pattern: RegExp }[] = [
  { label: "superlativo", pattern: /\b(?:o|a|os|as) (?:melhor|melhores|maior|maiores|mais (?:moderno|moderna|completo|completa|barato|barata|renomad[oa]))\b|\bnumero 1\b|\bn[oº°] ?1\b|\bunic[oa] (?:da|de|do) (?:cidade|regiao|bahia|estado)\b|\breferencia (?:em|na|no)\b/ },
  { label: "gratuidade, desconto ou sorteio", pattern: /\b(?:gratis|gratuit[oa]s?|desconto|promocao|promocional|sorteio|brinde|black friday|cupom)\b|\d+ ?% off\b/ },
  { label: "antes e depois", pattern: /\bantes e depois\b/ },
  { label: "garantia", pattern: /\bgarantid[oa]s?\b|\bgarantimos\b/ },
];

/** Motivos pelos quais o texto não deve ir para um anúncio médico (vazio = pode). */
export function checkMedicalAdText(text: string, bannedTerms: readonly string[] = []): string[] {
  const t = normalize(text);
  const reasons = AD_RULES.filter((r) => r.pattern.test(t)).map((r) => r.label);
  const letters = text.replace(/[^A-Za-zÀ-ÿ]/g, "");
  if (letters.length >= 8 && letters === letters.toUpperCase()) reasons.push("texto em caixa alta");
  const clinical = checkClinicalClaim(text);
  if (clinical.blocked) reasons.push(CLINICAL_CLAIM_LABELS[clinical.reason]);
  for (const term of findBannedTerms(text, bannedTerms)) reasons.push(`termo que a clínica não usa: ${term}`);
  return [...new Set(reasons)];
}

// ------------------------------------------------------------ prompt

const CFM_RULES = [
  "Regras de publicidade médica no Brasil (CFM e Código de Ética Médica) — obrigatórias:",
  "- Nada de superlativo ou comparação ('o melhor', 'número 1', 'referência', 'o mais moderno').",
  "- Nada de promessa ou garantia de resultado, cura, ausência de risco ou prazo de melhora.",
  "- Nada de consulta grátis, desconto, promoção, sorteio, brinde ou cupom para atrair paciente.",
  "- Nada de 'antes e depois', diagnóstico, nome de remédio, dose ou interpretação de exame.",
  "- Nada de medo ou sensacionalismo; tom informativo, acolhedor e sóbrio.",
  "- Não segmentar por doença ou condição de saúde (política da Meta e LGPD: dado sensível).",
  "- Não usar dado de paciente; não citar depoimento de paciente.",
  "- Sem emoji e sem caixa alta.",
].join("\n");

const KIND_INSTRUCTIONS: Record<AdKind, string> = {
  google: [
    "Monte uma campanha de Rede de Pesquisa do Google Ads para a clínica.",
    "Responda SOMENTE um JSON neste formato:",
    '{"adGroups":[{"name":"...","keywords":["..."],"headlines":["..."],"descriptions":["..."]}],"negativeKeywords":["..."],"sitelinks":[{"text":"...","description":"..."}]}',
    "- 2 a 4 grupos, um por tema de busca com intenção de marcar (não informacional).",
    "- 8 a 15 palavras-chave por grupo, em minúsculas, do jeito que o paciente digita, com a cidade quando fizer sentido. Sem urgência ou emergência.",
    `- 12 a 15 títulos por grupo, cada um com no máximo ${GOOGLE_HEADLINE_MAX} caracteres.`,
    `- 4 descrições por grupo, cada uma com no máximo ${GOOGLE_DESCRIPTION_MAX} caracteres.`,
    "- Títulos e descrições escritos como frase (primeira letra maiúscula), citando a cidade ou um diferencial real.",
    "- 15 a 30 palavras-chave negativas: buscas de quem NÃO vai marcar consulta particular (ex.: gratis, sus, emprego, curso, vaga, como fazer, o que é, sintomas, pdf). Não repita as regras abaixo como negativas.",
    `- 4 sitelinks com texto de até ${GOOGLE_SITELINK_MAX} caracteres.`,
  ].join("\n"),
  meta: [
    "Monte anúncios para Facebook e Instagram (Meta Ads) da clínica.",
    "Responda SOMENTE um JSON neste formato:",
    '{"variations":[{"primaryText":"...","headline":"...","description":"...","cta":"..."}],"audience":{"ageMin":25,"ageMax":65,"interests":["..."],"radiusKm":20}}',
    "- 3 variações com ângulos diferentes (conveniência, cuidado, informação).",
    `- primaryText de 2 a 4 frases curtas; headline com no máximo ${META_HEADLINE_MAX} caracteres.`,
    "- cta entre: Enviar mensagem, Saiba mais, Agendar agora, Ligar agora.",
    "- interests: interesses gerais (bem-estar, família, esporte), nunca doenças ou condições.",
  ].join("\n"),
  relatorio: [
    "Analise os números de anúncios colados pela clínica (Google Ads e/ou Meta Ads).",
    "Responda em texto simples, em português, com estas seções:",
    "1. Resumo em 3 linhas para o dono da clínica.",
    "2. Indicadores: investimento, cliques, CTR, CPC, conversas/leads e custo por lead — só os que aparecem nos dados.",
    "3. Alertas: orçamento queimando sem conversão, CTR baixo, custo por lead subindo.",
    "4. Três ações práticas para a próxima semana.",
    "Nunca invente número que não está nos dados; se faltar algo, diga o que exportar.",
  ].join("\n"),
};

type Msg = { role: "system" | "user"; content: string };

export function buildMarketingMessages(kind: AdKind, profile: ClinicAdProfile, briefing: AdBriefing): [Msg, Msg] {
  const system = [
    "Você é um assistente de marketing digital para clínicas médicas brasileiras.",
    KIND_INSTRUCTIONS[kind],
    kind === "relatorio" ? "" : CFM_RULES,
  ]
    .filter(Boolean)
    .join("\n\n");

  const lines = [
    `Clínica: ${profile.name}`,
    `Cidade: ${profile.city}${profile.neighborhood ? ` (bairro ${profile.neighborhood})` : ""}`,
    `Especialidades e serviços: ${profile.specialties.join(", ") || "não informado"}`,
  ];
  if (kind === "relatorio") {
    lines.push("", "Dados exportados:", (briefing.reportData ?? "").slice(0, 12_000));
  } else {
    lines.push(`O que anunciar: ${briefing.service}`);
    if (briefing.audience) lines.push(`Público: ${briefing.audience}`);
    if (briefing.differentials) lines.push(`Diferenciais reais da clínica: ${briefing.differentials}`);
    if (briefing.objective) lines.push(`Objetivo: ${{ whatsapp: "conversas no WhatsApp", ligacao: "ligações", site: "visitas ao site" }[briefing.objective]}`);
    if (briefing.radiusKm) lines.push(`Raio de alcance: ${briefing.radiusKm} km a partir da clínica`);
    if (briefing.dailyBudget) lines.push(`Orçamento diário: R$ ${briefing.dailyBudget}`);
  }
  return [
    { role: "system", content: system },
    { role: "user", content: lines.join("\n") },
  ];
}

// ------------------------------------------------------------ leitura da resposta

const asObj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const asStrings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter(Boolean) : [];
const asNum = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : null);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.toLowerCase()))].map((k) => xs.find((x) => x.toLowerCase() === k)!);

/** Mantém só os textos dentro do limite e sem problema de publicidade médica. */
function keepValid(texts: string[], max: number, what: string, warnings: string[], bannedTerms: readonly string[]): string[] {
  const out: string[] = [];
  for (const t of uniq(texts)) {
    if (t.length > max) {
      warnings.push(`${what} acima de ${max} caracteres removido: "${t}"`);
      continue;
    }
    const reasons = checkMedicalAdText(t, bannedTerms);
    if (reasons.length) {
      warnings.push(`${what} removido (${reasons.join(", ")}): "${t}"`);
      continue;
    }
    out.push(t.charAt(0).toUpperCase() + t.slice(1));
  }
  return out;
}

export function parseGoogleAds(raw: unknown, bannedTerms: readonly string[] = []): GoogleCampaign {
  const o = asObj(raw);
  const warnings: string[] = [];
  const adGroups = (Array.isArray(o.adGroups) ? o.adGroups : [])
    .map((g) => asObj(g))
    .map((g) => ({
      name: str(g.name) || "Grupo",
      keywords: uniq(asStrings(g.keywords).map((k) => k.toLowerCase())),
      headlines: keepValid(asStrings(g.headlines), GOOGLE_HEADLINE_MAX, "Título", warnings, bannedTerms).slice(0, 15),
      descriptions: keepValid(asStrings(g.descriptions), GOOGLE_DESCRIPTION_MAX, "Descrição", warnings, bannedTerms).slice(0, 4),
    }))
    .filter((g) => g.keywords.length > 0);
  for (const g of adGroups) {
    if (g.headlines.length < 3 || g.descriptions.length < 2)
      warnings.push(`Grupo "${g.name}" ficou com poucos textos (o Google pede ao menos 3 títulos e 2 descrições): gere de novo ou complete à mão.`);
  }
  const sitelinks = (Array.isArray(o.sitelinks) ? o.sitelinks : [])
    .map((s) => asObj(s))
    .map((s) => ({ text: str(s.text), description: str(s.description) }))
    .filter((s) => s.text && s.text.length <= GOOGLE_SITELINK_MAX && checkMedicalAdText(`${s.text} ${s.description}`, bannedTerms).length === 0);
  return { adGroups, negativeKeywords: uniq(asStrings(o.negativeKeywords).map((k) => k.toLowerCase())), sitelinks, warnings };
}

export function parseMetaAds(raw: unknown, profile: ClinicAdProfile): MetaCampaign {
  const o = asObj(raw);
  const warnings: string[] = [];
  if (!profile.technicalDirector)
    warnings.push("A clínica não tem responsável técnico cadastrado (Configurações › Preços e horários). O CFM exige nome e CRM no anúncio.");
  const rt = profile.technicalDirector ? `\n\nRT: ${profile.technicalDirector}` : "";

  const variations: MetaVariation[] = [];
  for (const v of (Array.isArray(o.variations) ? o.variations : []).map((x) => asObj(x))) {
    const variation = { primaryText: str(v.primaryText), headline: str(v.headline), description: str(v.description), cta: str(v.cta) || "Enviar mensagem" };
    if (!variation.primaryText || !variation.headline) continue;
    const reasons = checkMedicalAdText(`${variation.primaryText}\n${variation.headline}\n${variation.description}`, profile.bannedTerms);
    if (reasons.length) {
      warnings.push(`Variação "${variation.headline}" removida (${reasons.join(", ")}).`);
      continue;
    }
    if (variation.headline.length > META_HEADLINE_MAX || variation.primaryText.length > META_PRIMARY_MAX) {
      warnings.push(`Variação "${variation.headline}" removida: texto acima do limite.`);
      continue;
    }
    variations.push({ ...variation, primaryText: variation.primaryText + rt });
  }

  const a = asObj(o.audience);
  const interests = asStrings(a.interests).filter((i) => {
    // "você tem X" faz a trava clínica reconhecer X como doença (diabetes, ansiedade...).
    const bad = checkMedicalAdText(`você tem ${i}`).length > 0;
    if (bad) warnings.push(`Interesse "${i}" removido: segmentação por condição de saúde não é permitida.`);
    return !bad;
  });
  return { variations, audience: { ageMin: asNum(a.ageMin), ageMax: asNum(a.ageMax), interests, radiusKm: asNum(a.radiusKm) }, warnings };
}

// ------------------------------------------------------------ CSV (Google Ads Editor)

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV para Conta › Importar no Google Ads Editor. Tudo nasce pausado: a clínica revisa e
 * ativa. Uma linha por palavra-chave, uma por anúncio responsivo e as negativas da campanha. */
export function googleAdsCsv(campaign: string, c: GoogleCampaign, opts: { finalUrl?: string; dailyBudget?: number } = {}): string {
  const H = Array.from({ length: 15 }, (_, i) => `Headline ${i + 1}`);
  const D = Array.from({ length: 4 }, (_, i) => `Description ${i + 1}`);
  const header = ["Campaign", "Campaign Status", "Budget", "Ad Group", "Keyword", "Criterion Type", ...H, ...D, "Final URL", "Status"];
  const blank = (n: number) => Array<string>(n).fill("");
  const rows: (string | number)[][] = [[campaign, "Paused", opts.dailyBudget ?? "", "", "", "", ...blank(19), "", ""]];
  for (const g of c.adGroups) {
    for (const k of g.keywords) rows.push([campaign, "", "", g.name, k, "Phrase", ...blank(19), "", "Paused"]);
    rows.push([
      campaign, "", "", g.name, "", "",
      ...H.map((_, i) => g.headlines[i] ?? ""),
      ...D.map((_, i) => g.descriptions[i] ?? ""),
      opts.finalUrl ?? "", "Paused",
    ]);
  }
  for (const n of c.negativeKeywords) rows.push([campaign, "", "", "", n, "Negative Phrase", ...blank(19), "", ""]);
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}
