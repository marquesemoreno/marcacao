/** Pix no orçamento do paciente: lê o valor digitado e põe o copia e cola no fim da mensagem que a
 * recepção revisa. O código vem do servidor (actions/budget-followup.ts). Puro. */

const MAX_CENTAVOS = 10_000_000; // R$ 100 mil: acima disso é erro de digitação.

/** "1.500,50", "R$ 1500" ou "1500.5" em centavos; null se não for um valor de R$ 0,01 a R$ 100 mil. */
export function parsePixValue(raw: string): number | null {
  const s = raw.replace(/R\$|\s/g, "");
  if (!/^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$|^\d+\.\d{1,2}$/.test(s)) return null;
  const decimalPoint = /^\d+\.\d{1,2}$/.test(s);
  const centavos = Math.round(Number(decimalPoint ? s : s.replace(/\./g, "").replace(",", ".")) * 100);
  return isPixValue(centavos) ? centavos : null;
}

export const isPixValue = (centavos: number) => Number.isInteger(centavos) && centavos > 0 && centavos <= MAX_CENTAVOS;

const BLOCK = /\n*Pix copia e cola de [^\n]*:\n000201[^\n]*/g;

/** Clicar de novo troca o Pix anterior: a mensagem nunca leva dois códigos. */
export function withPix(text: string, centavos: number, code: string): string {
  const value = (centavos / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 });
  return `${text.replace(BLOCK, "").trimEnd()}\n\nPix copia e cola de R$ ${value}:\n${code}`.trimStart();
}
