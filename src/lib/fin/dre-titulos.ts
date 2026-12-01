/** Contas lançadas no Conecta (B2) na DRE de competência (§4.9 e): entra todo título aprovado
 * em diante, pago ou não; rascunho, aguardando aprovação e rejeitado ficam como "previsto",
 * fora do total; cancelado não entra. Cada apropriação já vem na conta do plano padrão. */
import type { SourceLine } from "./dre";

const PREVISTO = new Set(["RASCUNHO", "AGUARDANDO_APROVACAO", "REJEITADO"]);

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
