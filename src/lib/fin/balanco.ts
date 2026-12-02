/** Imobilizado e balanço patrimonial gerencial (Prioridade 3, item 16). Regras puras. */

export type Bem = { valorCentavos: number; residualCentavos: number; vidaUtilMeses: number; aquisicao: string; baixa: string | null };

/** Vida útil sugerida (meses), pelas taxas usuais da Receita. */
export const CATEGORIAS_BEM = {
  EQUIPAMENTO_MEDICO: { rotulo: "Equipamento médico", vidaUtilMeses: 120 },
  MOVEIS: { rotulo: "Móveis e utensílios", vidaUtilMeses: 120 },
  INFORMATICA: { rotulo: "Computadores e periféricos", vidaUtilMeses: 60 },
  VEICULO: { rotulo: "Veículo", vidaUtilMeses: 60 },
  BENFEITORIA: { rotulo: "Benfeitoria / reforma", vidaUtilMeses: 120 },
  IMOVEL: { rotulo: "Imóvel (construção)", vidaUtilMeses: 300 },
  OUTRO: { rotulo: "Outro", vidaUtilMeses: 120 },
} as const;
export type CategoriaBem = keyof typeof CATEGORIAS_BEM;

const meses = (de: string, ate: string) => (Number(ate.slice(0, 4)) - Number(de.slice(0, 4))) * 12 + Number(ate.slice(5, 7)) - Number(de.slice(5, 7));

/** Depreciação linear no fim do mês `mes` (AAAA-MM): começa no mês seguinte à compra e para no
 * residual; o resto da divisão cai no último mês. Fora do balanço: antes da compra e depois da baixa. */
export function depreciacao(b: Bem, mes: string) {
  const deprec = Math.max(0, b.valorCentavos - b.residualCentavos);
  const mensalCentavos = Math.floor(deprec / b.vidaUtilMeses);
  const n = meses(b.aquisicao, mes);
  if (n < 0 || (b.baixa && mes >= b.baixa.slice(0, 7))) return { mensalCentavos, acumuladaCentavos: 0, liquidoCentavos: 0 };
  const acumuladaCentavos = n >= b.vidaUtilMeses ? deprec : Math.floor((deprec * n) / b.vidaUtilMeses);
  return { mensalCentavos, acumuladaCentavos, liquidoCentavos: b.valorCentavos - acumuladaCentavos };
}

export const GRUPOS = { AC: "Ativo circulante", ANC: "Ativo não circulante", PC: "Passivo circulante", PNC: "Passivo não circulante", PL: "Patrimônio líquido" } as const;
export type Grupo = keyof typeof GRUPOS;
export type ItemBalanco = { grupo: Grupo; rotulo: string; centavos: number };

/** Ativo = passivo + PL: o PL informado (capital) mais a diferença, que fecha o balanço. */
export function montarBalanco(itens: ItemBalanco[]) {
  const soma = (g: Grupo[]) => itens.filter((i) => g.includes(i.grupo)).reduce((s, i) => s + i.centavos, 0);
  const ativoCentavos = soma(["AC", "ANC"]);
  const passivoCentavos = soma(["PC", "PNC"]);
  const plCentavos = ativoCentavos - passivoCentavos;
  const pl = [...itens.filter((i) => i.grupo === "PL"), { grupo: "PL" as const, rotulo: "Lucros acumulados e ajustes (diferença)", centavos: plCentavos - soma(["PL"]) }];
  const todos = [...itens.filter((i) => i.grupo !== "PL"), ...pl];
  const grupos = Object.fromEntries(
    (Object.keys(GRUPOS) as Grupo[]).map((g) => {
      const its = todos.filter((i) => i.grupo === g);
      return [g, { rotulo: GRUPOS[g], itens: its, totalCentavos: its.reduce((s, i) => s + i.centavos, 0) }];
    }),
  ) as Record<Grupo, { rotulo: string; itens: ItemBalanco[]; totalCentavos: number }>;
  return { ativoCentavos, passivoCentavos, plCentavos, grupos };
}
