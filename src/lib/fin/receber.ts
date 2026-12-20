/** Contas a receber próprias (2e): receita que o ERP da clínica não traz (aluguel de sala, venda, repasse). */

const GRUPOS = new Set(["RECEITA_BRUTA", "RESULTADO_FINANCEIRO", "NAO_OPERACIONAL"]);

/** A conta do plano (ou um grupo acima dela) já recebe valores do ERP da clínica. */
export const vemDoErp = (codigo: string, codigosErp: Iterable<string>) => [...codigosErp].some((c) => codigo === c || codigo.startsWith(`${c}.`));

/** A conta do plano aceita conta a receber? Recusa despesa e o que já vem do ERP (senão a DRE soma duas vezes). */
export function contaParaReceber(conta: { codigo: string; grupoDre: string }, codigosErp: Iterable<string>): { ok: true } | { ok: false; erro: string } {
  if (!GRUPOS.has(conta.grupoDre)) return { ok: false, erro: "Conta a receber só em conta de receita (grupos 1, 5 ou 7 do plano)." };
  if (vemDoErp(conta.codigo, codigosErp)) return { ok: false, erro: "Esta receita já vem do sistema da clínica (ERP): lançar aqui contaria em dobro." };
  return { ok: true };
}
