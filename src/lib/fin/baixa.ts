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

/** "Já foi paga" no formulário do lançamento: confere a baixa antes de gravar a conta. */
export function baixaNoLancamento(e: { data: string; hoje: string; pagoCentavos: number; valorCentavos: number; contaBancariaId: string | null }): { ok: true } | { ok: false; erro: string } {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(e.data)) return { ok: false, erro: "Data do pagamento inválida." };
  if (e.data > e.hoje) return { ok: false, erro: "A data do pagamento não pode ser no futuro." };
  if (!e.contaBancariaId) return { ok: false, erro: "Escolha a conta bancária de onde saiu o pagamento." };
  if (!Number.isSafeInteger(e.pagoCentavos) || e.pagoCentavos <= 0) return { ok: false, erro: "Informe o valor pago." };
  if (e.pagoCentavos > e.valorCentavos) return { ok: false, erro: "O valor pago passa do valor da conta: lance juros e multa pelo Pagar." };
  return { ok: true };
}

/** Depois de enviar a conta: aprovada já recebe o pagamento; senão o pagamento espera a aprovação. */
export const depoisDeEnviar = (etapa: string): "pagar" | "aguardar" => (etapa === "APROVADO" ? "pagar" : "aguardar");
