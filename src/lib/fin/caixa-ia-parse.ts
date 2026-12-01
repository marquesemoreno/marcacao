/** Converte os campos em texto que a IA devolve (formato brasileiro) para o formato da caixa.
 * Separado de caixa-ia.ts (que chama a IA) para ser testado sem rede. Nunca chuta: o que não
 * fecha vira null. */
import type { CamposIa } from "./caixa";

export function valorBr(s: unknown): number | null {
  if (typeof s !== "string" && typeof s !== "number") return null;
  let t = String(s).replace(/R\$\s?/i, "").replace(/\s/g, "");
  if (!/^\d[\d.,]*$/.test(t)) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ""); // "1.500" = mil e quinhentos
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

export function dataBr(s: unknown): string | null {
  if (typeof s !== "string") return null;
  const t = s.trim();
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (r) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t))) [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

const txt = (s: unknown, max = 120) => (typeof s === "string" && s.trim() ? s.trim().slice(0, max) : null);

export function camposDaIa(a: Record<string, unknown>): CamposIa & { valorCentavos: number | null } {
  const linha = typeof a.linhaDigitavel === "string" ? a.linhaDigitavel.replace(/\D/g, "") : "";
  return {
    valorCentavos: valorBr(a.valor),
    vencimento: dataBr(a.vencimento),
    emissao: dataBr(a.emissao),
    emissorCnpj: txt(a.emissorCnpj, 20),
    emissorNome: txt(a.emissorNome),
    numero: txt(a.numero, 40),
    linhaDigitavel: linha || null,
    descricao: txt(a.descricao, 200),
  };
}
