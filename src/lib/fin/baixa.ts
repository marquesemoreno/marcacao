/** Baixa de parcela (B4): quanto do pagamento abate a dívida e se a parcela fica quitada.
 * principal = pago + desconto − juros − multa. Juros e multa são despesa à parte; o desconto é
 * o que se deixou de pagar. Tudo em centavos inteiros. */

export type EntradaBaixa = {
  saldoCentavos: number;
  pagoCentavos: number;
  descontoCentavos?: number;
  jurosCentavos?: number;
  multaCentavos?: number;
};

const inteiroOk = (n: number) => Number.isSafeInteger(n) && n >= 0;

export function calcularBaixa(e: EntradaBaixa): { ok: true; principalCentavos: number; quita: boolean; novoSaldoCentavos: number } | { ok: false; erro: string } {
  const desconto = e.descontoCentavos ?? 0;
  const juros = e.jurosCentavos ?? 0;
  const multa = e.multaCentavos ?? 0;
  if (![e.pagoCentavos, desconto, juros, multa].every(inteiroOk)) return { ok: false, erro: "Valores inválidos." };
  if (e.saldoCentavos <= 0) return { ok: false, erro: "Esta parcela já está paga." };
  if (e.pagoCentavos <= 0) return { ok: false, erro: "Informe o valor pago." };
  const principal = e.pagoCentavos + desconto - juros - multa;
  if (principal <= 0) return { ok: false, erro: "Juros e multa não podem passar do valor pago." };
  if (principal > e.saldoCentavos) return { ok: false, erro: "O valor pago passa do que falta: lance a diferença como juros ou multa." };
  return { ok: true, principalCentavos: principal, quita: principal === e.saldoCentavos, novoSaldoCentavos: e.saldoCentavos - principal };
}

/** O estorno grava o principal com o sinal trocado, então a soma simples já desconta o estornado. */
export function saldoParcela(valorCentavos: number, baixas: { principalCentavos: number | null }[]): number {
  return valorCentavos - baixas.reduce((s, b) => s + (b.principalCentavos ?? 0), 0);
}

export function statusTitulo(parcelas: string[]): "ABERTO" | "PARCIAL" | "QUITADO" | "CANCELADO" {
  const vivas = parcelas.filter((p) => p !== "CANCELADA");
  if (!vivas.length) return "CANCELADO";
  if (vivas.every((p) => p === "QUITADA")) return "QUITADO";
  if (vivas.some((p) => p === "QUITADA" || p === "PARCIAL")) return "PARCIAL";
  return "ABERTO";
}
