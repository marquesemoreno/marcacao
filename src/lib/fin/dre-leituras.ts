/** Duas leituras da mesma DRE (Prioridade 2, item 9): a gerencial, em margem de contribuição
 * (variáveis × fixos), e a contábil BR (receita líquida → lucro bruto → EBITDA → LAIR). As duas
 * terminam no mesmo resultado; só a escada muda. Valores com sinal (receita +, gasto −). */

type Secao = { codigo: string; centavos: number };
export type Degrau = { rotulo: string; centavos: number; subtotal: boolean; pctBp: number | null };

const v = (secoes: Secao[], codigo: string) => secoes.find((s) => s.codigo === codigo)?.centavos ?? 0;
const comPct = (receita: number, d: Omit<Degrau, "pctBp">[]): Degrau[] => d.map((x) => ({ ...x, pctBp: receita > 0 ? Math.round((x.centavos / receita) * 10_000) : null }));

export function leituraGerencial(secoes: Secao[]): Degrau[] {
  const receita = v(secoes, "1");
  const variaveis = v(secoes, "2") + v(secoes, "3");
  const margem = receita + variaveis;
  const operacional = margem + v(secoes, "4");
  return comPct(receita, [
    { rotulo: "Receita bruta", centavos: receita, subtotal: false },
    { rotulo: "(−) Custos variáveis (deduções e custos diretos)", centavos: variaveis, subtotal: false },
    { rotulo: "Margem de contribuição", centavos: margem, subtotal: true },
    { rotulo: "(−) Custos fixos (despesas operacionais)", centavos: v(secoes, "4"), subtotal: false },
    { rotulo: "Resultado operacional", centavos: operacional, subtotal: true },
    { rotulo: "(±) Resultado financeiro", centavos: v(secoes, "5"), subtotal: false },
    { rotulo: "(−) IR e CSLL", centavos: v(secoes, "6"), subtotal: false },
    { rotulo: "Resultado líquido", centavos: operacional + v(secoes, "5") + v(secoes, "6"), subtotal: true },
  ]);
}

export function leituraContabil(secoes: Secao[]): Degrau[] {
  const receita = v(secoes, "1");
  const liquida = receita + v(secoes, "2");
  const bruto = liquida + v(secoes, "3");
  const ebitda = bruto + v(secoes, "4");
  const lair = ebitda + v(secoes, "5");
  return comPct(receita, [
    { rotulo: "Receita bruta", centavos: receita, subtotal: false },
    { rotulo: "(−) Deduções da receita", centavos: v(secoes, "2"), subtotal: false },
    { rotulo: "Receita líquida", centavos: liquida, subtotal: true },
    { rotulo: "(−) Custo dos serviços prestados", centavos: v(secoes, "3"), subtotal: false },
    { rotulo: "Lucro bruto", centavos: bruto, subtotal: true },
    { rotulo: "(−) Despesas operacionais", centavos: v(secoes, "4"), subtotal: false },
    { rotulo: "EBITDA", centavos: ebitda, subtotal: true },
    { rotulo: "(±) Resultado financeiro", centavos: v(secoes, "5"), subtotal: false },
    { rotulo: "Lucro antes do IR (LAIR)", centavos: lair, subtotal: true },
    { rotulo: "(−) IR e CSLL", centavos: v(secoes, "6"), subtotal: false },
    { rotulo: "Lucro líquido", centavos: lair + v(secoes, "6"), subtotal: true },
  ]);
}
