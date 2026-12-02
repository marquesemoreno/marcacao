/** Metas do mês e ponto de equilíbrio (Prioridade 2, item 8). Regras puras sobre as seções da
 * DRE (códigos "1" a "6" do plano padrão, valores com sinal: receita +, gasto −). */

type Secao = { codigo: string; centavos: number };
const total = (secoes: Secao[], codigo: string) => secoes.find((s) => s.codigo === codigo)?.centavos ?? 0;

export type PontoEquilibrio = {
  /** Margem de contribuição sobre a receita bruta, em pontos-base (10000 = 100%). */
  margemBp: number;
  /** Despesas operacionais + resultado financeiro negativo: o que custa abrir a porta. */
  fixosCentavos: number;
  /** Quanto faturar para empatar com a margem atual. */
  faturamentoCentavos: number;
  /** Receita − ponto de equilíbrio (negativo = abaixo do empate). */
  folgaCentavos: number;
};

export function pontoEquilibrio(secoes: Secao[]): PontoEquilibrio | null {
  const receita = total(secoes, "1");
  const margem = receita + total(secoes, "2") + total(secoes, "3");
  if (receita <= 0 || margem <= 0) return null;
  const fixos = -total(secoes, "4") + Math.max(0, -total(secoes, "5"));
  const faturamento = Math.round((fixos * receita) / margem);
  return { margemBp: Math.round((margem / receita) * 10_000), fixosCentavos: fixos, faturamentoCentavos: faturamento, folgaCentavos: receita - faturamento };
}

/** Tudo o que sai entre a receita bruta e o resultado líquido. */
export function gastosDoMes(secoes: Secao[]): number {
  return -["2", "3", "4", "5", "6"].reduce((s, c) => s + total(secoes, c), 0);
}

export type Meta = { mes: string; receitaCentavos: number | null; resultadoCentavos: number | null; gastoMaxCentavos: number | null };
export const META_PADRAO = "PADRAO";

/** A meta do mês, ou a padrão (vale para todo mês sem meta própria). */
export function metaDoMes(metas: Meta[], mes: string): Meta | null {
  return metas.find((m) => m.mes === mes) ?? metas.find((m) => m.mes === META_PADRAO) ?? null;
}

export type Situacao = "ATINGIDA" | "ABAIXO" | "NO_RITMO" | "FORA_DO_RITMO" | "DENTRO" | "ESTOUROU" | "VAI_ESTOURAR" | "EM_ANDAMENTO";

/** Antes disso o mês tem dias demais por vir: multiplicar o realizado inventaria número (e conta
 * grande, como o aluguel, cai de uma vez no começo). */
export const DIA_MIN_PROJECAO = 7;

/** Real × meta. Mês aberto (dia/diasNoMes): projeta o real no ritmo dos dias corridos.
 * ALCANCAR = receita e resultado (quanto mais, melhor); NAO_PASSAR = teto de gasto. */
export function progressoMeta(
  real: number,
  meta: number,
  opts: { sentido: "ALCANCAR" | "NAO_PASSAR"; dia?: number; diasNoMes?: number },
): { pctBp: number | null; projecaoCentavos: number | null; situacao: Situacao } {
  const pctBp = meta > 0 ? Math.round((real / meta) * 10_000) : null;
  const aberto = !!opts.dia && !!opts.diasNoMes && opts.dia < opts.diasNoMes;
  const cedo = aberto && opts.dia! < DIA_MIN_PROJECAO;
  const projecao = aberto && !cedo ? Math.round((real * opts.diasNoMes!) / opts.dia!) : null;
  let situacao: Situacao;
  if (opts.sentido === "ALCANCAR") {
    if (real >= meta) situacao = "ATINGIDA";
    else if (cedo) situacao = "EM_ANDAMENTO";
    else if (projecao == null) situacao = "ABAIXO";
    else situacao = projecao >= meta ? "NO_RITMO" : "FORA_DO_RITMO";
  } else {
    if (real > meta) situacao = "ESTOUROU";
    else if (cedo) situacao = "EM_ANDAMENTO";
    else situacao = projecao != null && projecao > meta ? "VAI_ESTOURAR" : "DENTRO";
  }
  return { pctBp, projecaoCentavos: projecao, situacao };
}
