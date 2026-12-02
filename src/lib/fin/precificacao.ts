/** Precificação de procedimento (Prioridade 3, item 17): quanto sobra de cada preço (particular e
 * cada convênio) depois de impostos, repasse, insumos e do tempo de sala. O custo do minuto de
 * sala vem dos fixos da DRE ÷ minutos em que as salas funcionam (Ocupação). Regras puras. */

type Secao = { codigo: string; centavos: number };
export type Procedimento = { duracaoMin: number; insumosCentavos: number; repasseBp: number; repasseFixoCentavos: number };
export type BasePreco = { custoMinutoCentavos: number | null; deducoesBp: number };

const total = (s: Secao[], c: string) => s.find((x) => x.codigo === c)?.centavos ?? 0;

/** Base de um mês: fixos (despesas + financeiro negativo, como no ponto de equilíbrio), custo do
 * minuto de sala e o peso das deduções (impostos) na receita. Null sem receita. */
export function baseDoMes(secoes: Secao[], minutosSala: number): (BasePreco & { fixosCentavos: number }) | null {
  const receita = total(secoes, "1");
  if (receita <= 0) return null;
  const fixos = -total(secoes, "4") + Math.max(0, -total(secoes, "5"));
  return {
    fixosCentavos: fixos,
    custoMinutoCentavos: minutosSala > 0 ? Math.round((fixos / minutosSala) * 100) / 100 : null,
    deducoesBp: Math.max(0, Math.round((-total(secoes, "2") / receita) * 10_000)),
  };
}

export function analisarPreco(p: Procedimento, precoCentavos: number, base: BasePreco) {
  const deducoes = Math.round((precoCentavos * base.deducoesBp) / 10_000);
  const repasse = Math.round((precoCentavos * p.repasseBp) / 10_000) + p.repasseFixoCentavos;
  const mc = precoCentavos - deducoes - repasse - p.insumosCentavos;
  const sala = base.custoMinutoCentavos == null ? null : Math.round(base.custoMinutoCentavos * p.duracaoMin);
  const resultado = mc - (sala ?? 0);
  return {
    precoCentavos,
    deducoesCentavos: deducoes,
    repasseCentavos: repasse,
    insumosCentavos: p.insumosCentavos,
    margemContribuicaoCentavos: mc,
    custoSalaCentavos: sala,
    resultadoCentavos: resultado,
    margemBp: precoCentavos > 0 ? Math.round((resultado / precoCentavos) * 10_000) : 0,
  };
}

/** Menor preço que deixa a margem-alvo: (insumos + repasse fixo + sala) ÷ (1 − deduções − repasse% − alvo).
 * Null quando o que é proporcional ao preço já come 100%. */
export function precoMinimo(p: Procedimento, base: BasePreco, margemAlvoBp: number): number | null {
  const sobra = 10_000 - base.deducoesBp - p.repasseBp - margemAlvoBp;
  if (sobra <= 0) return null;
  const fixosDoProc = p.insumosCentavos + p.repasseFixoCentavos + (base.custoMinutoCentavos == null ? 0 : base.custoMinutoCentavos * p.duracaoMin);
  let preco = Math.ceil((fixosDoProc * 10_000) / sobra);
  // Arredondamentos de cada parcela podem tirar um centavo da margem: sobe até bater.
  for (let i = 0; i < 1_000 && analisarPreco(p, preco, base).margemBp < margemAlvoBp; i++) preco++;
  return preco;
}
