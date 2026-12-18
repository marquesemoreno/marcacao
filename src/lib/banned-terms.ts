/**
 * Termos que a clínica não quer nos textos gerados pela IA ("barato", "promoção", nome de
 * concorrente). Conferido no código antes de sair, depois da trava clínica
 * (clinical-claim-guard.ts). A lista vive em AiAttendantConfig.bannedTerms e é editada pela
 * gestão em /clinic/ia. Só palavras da clínica — nada de dado de paciente.
 *
 * Inspirado no revisor e na lista negra do Central (github.com/matheusmongarde/central,
 * MIT, © 2026 Matheus Mongarde): palavra inteira, sem diferenciar maiúscula. Ver NOTICE.
 */

export const BANNED_TERMS_MAX = 30;
export const BANNED_TERM_MAX_LEN = 40;

const normalize = (t: string) =>
  t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Texto livre da tela → lista limpa: separa por linha, vírgula ou ponto e vírgula. */
export function parseBannedTerms(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const piece of raw.split(/[\n,;]+/)) {
    const term = piece.replace(/\s+/g, " ").trim();
    const key = normalize(term);
    if (!key || term.length > BANNED_TERM_MAX_LEN || seen.has(key)) continue;
    seen.add(key);
    out.push(term);
    if (out.length >= BANNED_TERMS_MAX) break;
  }
  return out;
}

/** Termos da lista que aparecem no texto como palavra inteira (sem acento, sem maiúscula). */
export function findBannedTerms(text: string, terms: readonly string[]): string[] {
  if (!terms.length) return [];
  const t = normalize(text);
  return terms.filter((term) => {
    const key = normalize(term);
    return key && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(key)}(?![\\p{L}\\p{N}])`, "u").test(t);
  });
}

export function bannedTermsRewriteInstruction(found: readonly string[]): string {
  return `Reescreva a sua última resposta sem usar estas palavras, que a clínica não usa: ${found.join(", ")}. Mantenha o mesmo sentido, curto e cordial. Responda só com o novo texto.`;
}

/** Depois da trava clínica: se a resposta tem termo da lista, reescreve uma vez; se ainda
 * tiver (ou a reescrita falhar ou cair na trava clínica), não envia — a conversa passa à
 * equipe, como já acontece com a trava clínica. Sem termos, não muda nada. */
export async function enforceBannedTerms<R extends { text: string | null }>(
  result: R,
  terms: readonly string[],
  rewrite: (instruction: string) => Promise<string | null>,
  isClinicalBlocked: (text: string) => boolean,
): Promise<R & { bannedRewritten: boolean; bannedBlock: boolean }> {
  const found = result.text ? findBannedTerms(result.text, terms) : [];
  if (!found.length) return { ...result, bannedRewritten: false, bannedBlock: false };
  const rewritten = await rewrite(bannedTermsRewriteInstruction(found));
  if (!rewritten || findBannedTerms(rewritten, terms).length || isClinicalBlocked(rewritten))
    return { ...result, text: null, bannedRewritten: true, bannedBlock: true };
  return { ...result, text: rewritten, bannedRewritten: true, bannedBlock: false };
}
