/** Lista de contas do sistema de origem para a gestão classificar no plano padrão. */
import { suggestChartCode } from "./account-suggest";
import { DEFAULT_CHART } from "./chart-of-accounts";
import type { SourceLine } from "./dre";

export type AccountToClassify = {
  contaId: string;
  contaNome: string;
  /** Tipo de maior valor no período (uma conta pode ter receita e despesa). */
  tipo: "R" | "P";
  /** Movimento total do período (receita + despesa, em módulo). */
  centavos: number;
  salvo: string | null;
  sugestao: string | null;
};

const LEAVES = new Set(DEFAULT_CHART.filter((c) => c.aceitaLancamento).map((c) => c.codigo));

export function validateMappingCode(codigo: string): boolean {
  return LEAVES.has(codigo);
}

export function accountsToClassify(linhas: SourceLine[], salvos: Record<string, string>): AccountToClassify[] {
  const porConta = new Map<string, { contaNome: string; R: number; P: number }>();
  for (const l of linhas) {
    const acc = porConta.get(l.contaId) ?? { contaNome: l.contaNome, R: 0, P: 0 };
    acc[l.tipo] += l.centavos;
    porConta.set(l.contaId, acc);
  }
  return [...porConta.entries()]
    .map(([contaId, { contaNome, R, P }]) => {
      const tipo: "R" | "P" = R >= P ? "R" : "P";
      return { contaId, contaNome, tipo, centavos: R + P, salvo: salvos[contaId] ?? null, sugestao: suggestChartCode(contaNome, tipo) };
    })
    .sort((a, b) => b.centavos - a.centavos);
}
