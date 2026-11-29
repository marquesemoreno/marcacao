/** Saldo, estorno e transferência (docs/PLANO_MODULO_FINANCEIRO.md §4.1).
 * Movimento de caixa é append-only: nunca se altera nem se apaga — corrige-se com estorno.
 * O saldo nunca é gravado; é sempre calculado a partir dos movimentos. */
import { assertCentavos } from "./money";

export type Direcao = "ENTRADA" | "SAIDA";

export type Movement = {
  id: string;
  contaId: string;
  direcao: Direcao;
  /** Sempre positivo; o sentido vem de `direcao`. */
  valorCentavos: number;
  /** Data do caixa, "AAAA-MM-DD". */
  dataCaixa: string;
  estornoDeId: string | null;
};

export type MovementDraft = Omit<Movement, "id">;

const opposite = (d: Direcao): Direcao => (d === "ENTRADA" ? "SAIDA" : "ENTRADA");

/** Saldo inicial + entradas − saídas; com `ate`, só movimentos até essa data (inclusive). */
export function accountBalance(saldoInicialCentavos: number, movimentos: Movement[], ate?: string): number {
  return movimentos
    .filter((m) => !ate || m.dataCaixa <= ate)
    .reduce((saldo, m) => saldo + (m.direcao === "ENTRADA" ? m.valorCentavos : -m.valorCentavos), saldoInicialCentavos);
}

/** Monta o estorno de um movimento: mesmo valor e conta, sentido oposto, apontando o original. */
export function buildReversal(original: Movement, existentes: Movement[], dataCaixa: string): MovementDraft {
  if (original.estornoDeId) throw new Error("Não se estorna um estorno: lance o movimento certo de novo");
  if (existentes.some((m) => m.estornoDeId === original.id)) throw new Error("Este movimento já foi estornado");
  return {
    contaId: original.contaId,
    direcao: opposite(original.direcao),
    valorCentavos: original.valorCentavos,
    dataCaixa,
    estornoDeId: original.id,
  };
}

/** Transferência = dois movimentos (saída na origem, entrada no destino). Fica fora da DRE. */
export function buildTransfer(
  deContaId: string,
  paraContaId: string,
  valorCentavos: number,
  dataCaixa: string,
): [MovementDraft, MovementDraft] {
  assertCentavos(valorCentavos);
  if (valorCentavos <= 0) throw new Error("O valor da transferência precisa ser positivo");
  if (deContaId === paraContaId) throw new Error("Origem e destino precisam ser contas diferentes");
  const base = { valorCentavos, dataCaixa, estornoDeId: null };
  return [
    { ...base, contaId: deContaId, direcao: "SAIDA" },
    { ...base, contaId: paraContaId, direcao: "ENTRADA" },
  ];
}
