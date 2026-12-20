import { TIPO_ESPERA } from "./conta-espera";
import { lerData } from "./planilha";

/** Transferência entre contas próprias: dois movimentos ligados (saída e entrada), fora da DRE e
 * do caixa do mês. Conta bloqueada e mês fechado são recusados pelo banco (gatilhos). */

export type ContaTransferencia = { id: string; apelido: string; tipo: string; ativo: boolean; saldoInicialData: string };

/** Cartão se paga pela fatura; "Banco a identificar" tem o próprio caminho. */
export const TIPOS_SEM_TRANSFERENCIA = ["CARTAO_CREDITO", TIPO_ESPERA];

/** Devolve o motivo da recusa, ou null. `de`/`para` nulos = não são contas desta empresa. */
export function conferirTransferencia(t: { de: ContaTransferencia | null; para: ContaTransferencia | null; valorCentavos: number; data: string; hoje: string }): string | null {
  if (!t.de || !t.para) return "Conta bancária não encontrada.";
  if (t.de.id === t.para.id) return "Origem e destino precisam ser contas diferentes.";
  for (const c of [t.de, t.para]) {
    if (!c.ativo) return `A conta ${c.apelido} está desativada.`;
    if (c.tipo === TIPO_ESPERA) return "Banco a identificar não faz transferência: identifique o valor na Conciliação.";
    if (c.tipo === "CARTAO_CREDITO") return "Cartão não faz transferência: pague a fatura em Contas a pagar.";
  }
  if (!Number.isSafeInteger(t.valorCentavos) || t.valorCentavos <= 0) return "Informe o valor da transferência.";
  if (lerData(t.data) !== t.data) return "Data da transferência inválida.";
  if (t.data > t.hoje) return "A data da transferência não pode ser no futuro.";
  for (const c of [t.de, t.para])
    if (t.data < c.saldoInicialData) return `A data é anterior ao saldo inicial da conta ${c.apelido} (${c.saldoInicialData.split("-").reverse().join("/")}).`;
  return null;
}
