/** DRE comparativa: vários meses lado a lado, com o peso de cada linha na receita bruta do mês
 * (análise vertical) e a variação do último mês contra o anterior (análise horizontal). */
import type { Dre } from "./dre";

export type CompareRow = {
  /** s:<seção> · l:<conta> · t:<subtotal> */
  key: string;
  nivel: "secao" | "linha" | "subtotal";
  label: string;
  valores: number[];
  total: number;
  /** valor ÷ receita bruta do mês; null sem receita. */
  pesos: (number | null)[];
  /** último mês contra o anterior; null sem base. */
  variacao: number | null;
};

export type DreComparison = { meses: string[]; linhas: CompareRow[] };

/** N meses AAAA-MM em ordem crescente, terminando em `month`. */
export function monthsEnding(month: string, n: number): string[] {
  const [y, m] = month.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - 1 - (n - 1 - i), 1)).toISOString().slice(0, 7));
}

export type ComparePeriodo = { modo: "seguidos" | "ano"; meses: string[] };

/** Opção do seletor: "3" | "6" | "12" meses seguidos, ou "ano" = o mesmo mês do ano anterior
 * e o mês (duas chamadas à ponte, a variação fica contra o ano anterior). */
export function comparePeriodo(month: string, opcao: string | undefined): ComparePeriodo {
  if (opcao === "ano") return { modo: "ano", meses: [`${Number(month.slice(0, 4)) - 1}${month.slice(4)}`, month] };
  const n = ["3", "6", "12"].includes(opcao ?? "") ? Number(opcao) : 6;
  return { modo: "seguidos", meses: monthsEnding(month, n) };
}

/** Mudança sobre o valor absoluto do anterior: despesa que cresce dá variação negativa (piora). */
export function variacao(atual: number, anterior: number): number | null {
  if (anterior === 0) return null;
  return (atual - anterior) / Math.abs(anterior);
}

const SUBTOTAIS: { depoisDe: string; key: keyof Dre["subtotais"]; label: string }[] = [
  { depoisDe: "2", key: "receitaLiquida", label: "Receita líquida" },
  { depoisDe: "3", key: "margemContribuicao", label: "Margem de contribuição" },
  { depoisDe: "4", key: "ebitda", label: "EBITDA" },
  { depoisDe: "6", key: "resultadoLiquido", label: "Resultado líquido" },
];

export function compareDre(colunas: { month: string; dre: Dre }[]): DreComparison {
  const bases = colunas.map((c) => c.dre.subtotais.receitaBruta);
  const row = (key: string, nivel: CompareRow["nivel"], label: string, valores: number[]): CompareRow => ({
    key,
    nivel,
    label,
    valores,
    total: valores.reduce((s, v) => s + v, 0),
    pesos: valores.map((v, i) => (bases[i] > 0 ? v / bases[i] : null)),
    variacao: valores.length >= 2 ? variacao(valores[valores.length - 1], valores[valores.length - 2]) : null,
  });

  const linhas: CompareRow[] = [];
  const secoes = colunas[0]?.dre.secoes ?? [];
  for (const secao of secoes) {
    const doMes = (codigo: string) => colunas.map((c) => c.dre.secoes.find((s) => s.codigo === codigo)?.centavos ?? 0);
    linhas.push(row(`s:${secao.codigo}`, "secao", `${secao.codigo} ${secao.nome}`, doMes(secao.codigo)));

    const contas = secao.linhas
      .map((l) => ({
        l,
        valores: colunas.map((c) => c.dre.secoes.find((s) => s.codigo === secao.codigo)?.linhas.find((x) => x.codigo === l.codigo)?.centavos ?? 0),
      }))
      .filter(({ valores }) => valores.some((v) => v !== 0));
    // Uma conta só com valor na seção repetiria a linha da seção.
    if (contas.length > 1) for (const { l, valores } of contas) linhas.push(row(`l:${l.codigo}`, "linha", `${l.codigo} ${l.nome}`, valores));

    for (const t of SUBTOTAIS.filter((s) => s.depoisDe === secao.codigo))
      linhas.push(row(`t:${t.key}`, "subtotal", t.label, colunas.map((c) => c.dre.subtotais[t.key])));
  }
  return { meses: colunas.map((c) => c.month), linhas };
}
