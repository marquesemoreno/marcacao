/** DRE gerencial pelo plano de contas padrão (docs/PLANO_MODULO_FINANCEIRO.md §4.5).
 * Entra o total por conta do sistema de origem (ERP ou Nibo) e o mapa "conta de origem →
 * código do plano padrão"; sai a DRE com os subtotais de clínica. Sinal: receita (R) soma,
 * despesa (P) subtrai — assim uma conta de resultado financeiro pode ter juros pagos e
 * rendimentos juntos. Dinheiro em centavos. */
import { DEFAULT_CHART, parentCode, type ChartAccount } from "./chart-of-accounts";
import { reaisToCentavos } from "./money";

export type SourceLine = { contaId: string; contaNome: string; tipo: "R" | "P"; centavos: number };

export type DreLine = { codigo: string; nome: string; centavos: number };
export type DreSection = { codigo: string; nome: string; centavos: number; linhas: DreLine[] };

export type Dre = {
  secoes: DreSection[];
  subtotais: {
    receitaBruta: number;
    receitaLiquida: number;
    margemContribuicao: number;
    ebitda: number;
    resultadoLiquido: number;
  };
  /** Fora do resultado: não operacional entra só no caixa; transferência não entra em nada. */
  foraDaDre: { naoOperacionalCentavos: number; transferenciasCentavos: number };
  naoClassificado: { centavos: number; contas: SourceLine[] };
};

/** Seções da DRE, na ordem em que aparecem (raízes do plano padrão). */
const DRE_ROOTS = ["1", "2", "3", "4", "5", "6"];
const rootOf = (codigo: string): string => {
  let c = codigo;
  for (let p = parentCode(c); p !== null; p = parentCode(c)) c = p;
  return c;
};

export function buildDre(linhas: SourceLine[], mapa: Record<string, string>, chart: ChartAccount[] = DEFAULT_CHART): Dre {
  const leaves = new Map(chart.filter((c) => c.aceitaLancamento).map((c) => [c.codigo, c]));
  const porCodigo = new Map<string, number>();
  const naoClassificadas: SourceLine[] = [];

  for (const l of linhas) {
    const codigo = mapa[l.contaId];
    if (!codigo || !leaves.has(codigo)) {
      naoClassificadas.push(l);
      continue;
    }
    const signed = l.tipo === "R" ? l.centavos : -l.centavos;
    porCodigo.set(codigo, (porCodigo.get(codigo) ?? 0) + signed);
  }

  const secoes: DreSection[] = DRE_ROOTS.map((root) => {
    const raiz = chart.find((c) => c.codigo === root);
    const linhasSecao = [...leaves.values()]
      .filter((c) => rootOf(c.codigo) === root)
      .map((c) => ({ codigo: c.codigo, nome: c.nome, centavos: porCodigo.get(c.codigo) ?? 0 }));
    return {
      codigo: root,
      nome: raiz?.nome ?? root,
      centavos: linhasSecao.reduce((s, l) => s + l.centavos, 0),
      linhas: linhasSecao,
    };
  });
  const total = (root: string) => secoes.find((s) => s.codigo === root)?.centavos ?? 0;
  const somaRaiz = (root: string) =>
    [...porCodigo.entries()].filter(([codigo]) => rootOf(codigo) === root).reduce((s, [, v]) => s + v, 0);

  const receitaBruta = total("1");
  const receitaLiquida = receitaBruta + total("2");
  const margemContribuicao = receitaLiquida + total("3");
  const ebitda = margemContribuicao + total("4");
  const resultadoLiquido = ebitda + total("5") + total("6");

  return {
    secoes,
    subtotais: { receitaBruta, receitaLiquida, margemContribuicao, ebitda, resultadoLiquido },
    foraDaDre: { naoOperacionalCentavos: somaRaiz("7"), transferenciasCentavos: somaRaiz("8") },
    naoClassificado: {
      centavos: naoClassificadas.reduce((s, l) => s + (l.tipo === "R" ? l.centavos : -l.centavos), 0),
      contas: naoClassificadas,
    },
  };
}

/** Linhas da ponte [id da conta, nome, "R"|"P", total em reais] → SourceLine.
 * Linha quebrada é descartada e contada, nunca somada. */
export function parseBridgeDreLines(raw: unknown[]): { linhas: SourceLine[]; descartadas: number } {
  const linhas: SourceLine[] = [];
  let descartadas = 0;
  for (const row of raw) {
    const [contaId, contaNome, tipo, total] = Array.isArray(row) ? row : [];
    const ok =
      typeof contaId === "string" &&
      contaId !== "" &&
      typeof contaNome === "string" &&
      contaNome.trim() !== "" &&
      (tipo === "R" || tipo === "P") &&
      typeof total === "number" &&
      Number.isFinite(total);
    if (!ok) {
      descartadas++;
      continue;
    }
    linhas.push({ contaId, contaNome: contaNome.trim(), tipo, centavos: reaisToCentavos(total) });
  }
  return { linhas, descartadas };
}
