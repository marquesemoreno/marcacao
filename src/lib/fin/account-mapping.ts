/** Lista de contas do sistema de origem para a gestão classificar no plano padrão. */
import { suggestChartCode, type ContaSugerivel } from "./account-suggest";
import { DEFAULT_CHART, type ChartAccount } from "./chart-of-accounts";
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

/** Conta final (que recebe lançamento) do plano da empresa. */
export function validateMappingCode(codigo: string, chart: ChartAccount[] = DEFAULT_CHART): boolean {
  return chart.some((c) => c.codigo === codigo && c.aceitaLancamento);
}

export function accountsToClassify(linhas: SourceLine[], salvos: Record<string, string>, plano: ContaSugerivel[] = DEFAULT_CHART): AccountToClassify[] {
  const porConta = new Map<string, { contaNome: string; R: number; P: number }>();
  for (const l of linhas) {
    const acc = porConta.get(l.contaId) ?? { contaNome: l.contaNome, R: 0, P: 0 };
    acc[l.tipo] += l.centavos;
    porConta.set(l.contaId, acc);
  }
  return [...porConta.entries()]
    .map(([contaId, { contaNome, R, P }]) => {
      const tipo: "R" | "P" = R >= P ? "R" : "P";
      return { contaId, contaNome, tipo, centavos: R + P, salvo: salvos[contaId] ?? null, sugestao: suggestChartCode(contaNome, tipo, plano) };
    })
    .sort((a, b) => b.centavos - a.centavos);
}
