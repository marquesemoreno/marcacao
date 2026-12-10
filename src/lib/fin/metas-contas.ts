/** Meta por conta do plano (Fatia 4f): teto de gasto ou alvo de receita numa conta, com a mesma
 * situação das metas gerais. A conta soma as filhas ("4.2" pega "4.2.01"). */
import { META_PADRAO, progressoMeta, type Situacao } from "./metas";

export type MetaConta = { mes: string; contaCodigo: string; valorCentavos: number };
type Secao = { codigo: string; linhas: { codigo: string; centavos: number }[] };

export type ProgressoConta = {
  contaCodigo: string;
  nome: string;
  propria: boolean;
  sentido: "ALCANCAR" | "NAO_PASSAR";
  real: number;
  meta: number;
  pctBp: number | null;
  projecaoCentavos: number | null;
  situacao: Situacao;
};

const dentro = (codigo: string, conta: string) => codigo === conta || codigo.startsWith(`${conta}.`);

export function metasPorConta(metas: MetaConta[], mes: string, secoes: Secao[], nomes: Record<string, string>, ritmo: { dia?: number; diasNoMes?: number } = {}): ProgressoConta[] {
  const valendo = new Map<string, MetaConta>();
  for (const m of metas) {
    if (m.mes !== mes && m.mes !== META_PADRAO) continue;
    if (m.mes === mes || !valendo.has(m.contaCodigo)) valendo.set(m.contaCodigo, m);
  }
  const linhas = secoes.flatMap((s) => s.linhas);
  return [...valendo.values()]
    .sort((a, b) => a.contaCodigo.localeCompare(b.contaCodigo, "pt-BR", { numeric: true }))
    .map((m) => {
      const sentido = m.contaCodigo.split(".")[0] === "1" ? ("ALCANCAR" as const) : ("NAO_PASSAR" as const);
      const soma = linhas.reduce((t, l) => t + (dentro(l.codigo, m.contaCodigo) ? l.centavos : 0), 0);
      const real = sentido === "ALCANCAR" ? soma : soma === 0 ? 0 : -soma;
      const nome = nomes[m.contaCodigo];
      return { contaCodigo: m.contaCodigo, nome: nome ? `${m.contaCodigo} ${nome}` : m.contaCodigo, propria: m.mes === mes, sentido, real, meta: m.valorCentavos, ...progressoMeta(real, m.valorCentavos, { sentido, ...ritmo }) };
    });
}
