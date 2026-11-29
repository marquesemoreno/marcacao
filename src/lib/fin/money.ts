/** Dinheiro do módulo financeiro: sempre inteiro em centavos (nunca float).
 * Ver docs/PLANO_MODULO_FINANCEIRO.md §3.3. */

// "1.234,56" | "1234,56" | "250" | "-0,5" — milhar com ponto opcional, até 2 casas com vírgula.
const BRL = /^(-?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/;

/** Lê um valor digitado no formato brasileiro ("1.234,56") e devolve centavos.
 * Recusa o ambíguo ("1,234", "12,3,4") em vez de adivinhar. */
export function toCentavos(input: string): number {
  const text = input.replace(/^\s*R\$\s*/i, "").trim();
  const match = BRL.exec(text);
  if (!match) throw new Error(`Valor inválido: "${input}"`);
  const [, sign, intPart, decPart = ""] = match;
  const cents = Number(intPart.replace(/\./g, "")) * 100 + Number(decPart.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) throw new Error(`Valor inválido: "${input}"`);
  return sign ? -cents : cents;
}

/** Centavos → "R$ 1.234,56" (negativo: "-R$ 19,90"). Espaço comum, não o NBSP do Intl. */
export function formatBRL(centavos: number): string {
  assertCentavos(centavos);
  const abs = Math.abs(centavos);
  const reais = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const cents = String(abs % 100).padStart(2, "0");
  return `${centavos < 0 ? "-" : ""}R$ ${reais},${cents}`;
}

/** Divide um total em N parcelas iguais; a sobra de centavos vai na última.
 * A soma das parcelas é sempre exatamente o total. */
export function splitInstallments(totalCentavos: number, count: number): number[] {
  assertCentavos(totalCentavos);
  if (!Number.isInteger(count) || count < 1) throw new Error(`Número de parcelas inválido: ${count}`);
  if (totalCentavos < count) throw new Error("Cada parcela precisa ter pelo menos 1 centavo");
  const base = Math.floor(totalCentavos / count);
  const parts = Array<number>(count).fill(base);
  parts[count - 1] = totalCentavos - base * (count - 1);
  return parts;
}

export function assertCentavos(value: number): void {
  if (!Number.isSafeInteger(value)) throw new Error(`Centavos precisam ser inteiros: ${value}`);
}

/** Reais vindos de outro sistema (número com ruído de float) → centavos inteiros. */
export function reaisToCentavos(reais: number): number {
  return Math.round(Number((reais * 100).toFixed(6)));
}
