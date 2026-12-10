/** Contas lançadas no Conecta (B2) na DRE de competência (§4.9 e): entra todo título aprovado
 * em diante, pago ou não; rascunho, aguardando aprovação e rejeitado ficam como "previsto",
 * fora do total; cancelado não entra. Cada apropriação já vem na conta do plano padrão. */
import type { SourceLine } from "./dre";

const PREVISTO = new Set(["RASCUNHO", "AGUARDANDO_APROVACAO", "REJEITADO"]);
/** A conta soma na DRE de competência nesta etapa (aprovada em diante, não cancelada). */
export const contaNaDre = (etapa: string) => etapa !== "CANCELADO" && !PREVISTO.has(etapa);

export type ApropriacaoDre = { etapa: string; natureza: string; codigo: string; nome: string; centavos: number };

export function linhasDosTitulos(aps: ApropriacaoDre[]) {
  const porConta = new Map<string, SourceLine>();
  let lancadoCentavos = 0;
  let previstoCentavos = 0;
  for (const a of aps) {
    if (a.etapa === "CANCELADO") continue;
    if (PREVISTO.has(a.etapa)) {
      previstoCentavos += a.centavos;
      continue;
    }
    lancadoCentavos += a.centavos;
    const tipo = a.natureza === "RECEBER" ? "R" : "P";
    const contaId = `conecta:${a.codigo}${tipo === "R" ? ":r" : ""}`;
    const l = porConta.get(contaId) ?? { contaId, contaNome: a.nome, tipo, centavos: 0 };
    l.centavos += a.centavos;
    porConta.set(contaId, l);
  }
  const linhas = [...porConta.values()].sort((x, y) => x.contaId.localeCompare(y.contaId));
  const mapa = Object.fromEntries(linhas.map((l) => [l.contaId, l.contaId.split(":")[1]]));
  return { linhas, mapa, lancadoCentavos, previstoCentavos };
}

/** Pagamentos do mês (2a): juros e multa são custo do atraso, no mês do pagamento, em 5.1;
 * desconto obtido entra como receita em 5.6. Recebimentos (2e-2): juros e multa recebidos são
 * receita em 5.6; desconto concedido é dedução em 2.3. Estornados ficam de fora (quem chama filtra). */
export function linhasDosPagamentos(pagamentos: { natureza?: string; jurosCentavos: number; multaCentavos: number; descontoCentavos: number }[]) {
  const soma = (rec: boolean, f: (p: (typeof pagamentos)[number]) => number) => pagamentos.filter((p) => (p.natureza === "RECEBER") === rec).reduce((s, p) => s + f(p), 0);
  const encargos = soma(false, (p) => p.jurosCentavos + p.multaCentavos);
  const descontos = soma(false, (p) => p.descontoCentavos);
  const recebidos = soma(true, (p) => p.jurosCentavos + p.multaCentavos);
  const concedidos = soma(true, (p) => p.descontoCentavos);
  const linhas: SourceLine[] = [];
  if (encargos) linhas.push({ contaId: "conecta-baixa:5.1", contaNome: "Juros e multas pagos", tipo: "P", centavos: encargos });
  if (descontos) linhas.push({ contaId: "conecta-baixa:5.6:r", contaNome: "Descontos obtidos", tipo: "R", centavos: descontos });
  if (recebidos) linhas.push({ contaId: "conecta-receb:5.6:r", contaNome: "Juros e multas recebidos", tipo: "R", centavos: recebidos });
  if (concedidos) linhas.push({ contaId: "conecta-receb:2.3", contaNome: "Descontos concedidos", tipo: "P", centavos: concedidos });
  return { linhas, mapa: Object.fromEntries(linhas.map((l) => [l.contaId, l.contaId.split(":")[1]])) };
}
