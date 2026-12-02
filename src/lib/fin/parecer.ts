/** "Palavra do analista" (Prioridade 2, item 10): 3 a 5 frases sobre o mês, montadas por regra a
 * partir dos números da DRE. Sem IA de propósito: toda frase sai de um número que está na tela,
 * então o parecer nunca inventa valor. Ordem: alerta, resultado, receita, meta, gasto, empate, margem. */
import { formatBRL } from "./money";
import type { PontoEquilibrio } from "./metas";

type Linha = { codigo: string; nome: string; centavos: number };
type Secao = { codigo: string; centavos: number; linhas: Linha[] };

export type EntradaParecer = {
  atual: Secao[];
  anterior: { rotulo: string; secoes: Secao[] } | null;
  mesAberto: boolean;
  /** Contas obrigatórias que faltam no mês. */
  faltantes: number;
  metaReceita: { meta: number; projecaoCentavos: number | null } | null;
  pontoEquilibrio: PontoEquilibrio | null;
};

const v = (s: Secao[], c: string) => s.find((x) => x.codigo === c)?.centavos ?? 0;
const receita = (s: Secao[]) => v(s, "1");
const margem = (s: Secao[]) => v(s, "1") + v(s, "2") + v(s, "3");
const resultado = (s: Secao[]) => ["1", "2", "3", "4", "5", "6"].reduce((t, c) => t + v(s, c), 0);
const pct = (x: number) => `${x.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const MAX = 5;

export function parecerDoMes(e: EntradaParecer): string[] {
  const { atual } = e;
  // Mês em andamento contra o anterior inteiro seria injusto: só compara mês fechado.
  const anterior = e.mesAberto ? null : e.anterior;
  const temMovimento = atual.some((s) => s.centavos !== 0);
  if (!temMovimento) return ["Ainda não há receita nem gasto lançados neste mês."];
  const frases: string[] = [];
  const rec = receita(atual);
  const res = resultado(atual);

  if (e.faltantes > 0)
    frases.push(
      e.faltantes === 1
        ? "Atenção: 1 conta obrigatória ainda não foi lançada; o resultado está melhor do que deve ficar."
        : `Atenção: ${e.faltantes} contas obrigatórias ainda não foram lançadas; o resultado está melhor do que deve ficar.`,
    );

  const quando = e.mesAberto ? "Até agora o mês tem" : "O mês fechou com";
  if (res >= 0) frases.push(`${quando} lucro de ${formatBRL(res)}${rec > 0 ? `, ${pct((res / rec) * 100)} da receita` : ""}.`);
  else frases.push(`${quando} prejuízo de ${formatBRL(-res)}.`);

  if (anterior) {
    const ant = receita(anterior.secoes);
    if (ant > 0) {
      const varPct = ((rec - ant) / ant) * 100;
      if (Math.abs(varPct) < 2) frases.push(`A receita ficou estável em relação a ${anterior.rotulo}.`);
      else frases.push(`A receita ${varPct > 0 ? "subiu" : "caiu"} ${pct(Math.abs(varPct))} sobre ${anterior.rotulo} (${formatBRL(ant)} → ${formatBRL(rec)}).`);
    }
  }

  if (e.metaReceita && e.metaReceita.meta > 0) {
    const { meta, projecaoCentavos } = e.metaReceita;
    if (rec >= meta) frases.push(`Bateu a meta de faturamento de ${formatBRL(meta)}.`);
    else if (e.mesAberto && projecaoCentavos != null)
      frases.push(`No ritmo atual o mês fecha com ${formatBRL(projecaoCentavos)} de receita, ${projecaoCentavos >= meta ? "acima" : "abaixo"} da meta de ${formatBRL(meta)}.`);
    else if (e.mesAberto) frases.push(`Faltam ${formatBRL(meta - rec)} para a meta de faturamento de ${formatBRL(meta)}; ainda é cedo para projetar o mês.`);
    else frases.push(`Ficou ${pct(((meta - rec) / meta) * 100)} abaixo da meta de faturamento (${formatBRL(meta)}).`);
  }

  if (anterior) {
    // Gasto = linha de dedução, custo ou despesa (valores negativos): o que mais cresceu.
    const antPorCodigo = new Map(anterior.secoes.flatMap((s) => s.linhas).map((l) => [l.codigo, l.centavos]));
    const subidas = atual
      .filter((s) => ["2", "3", "4"].includes(s.codigo))
      .flatMap((s) => s.linhas)
      .map((l) => ({ nome: l.nome, aumento: (antPorCodigo.get(l.codigo) ?? 0) - l.centavos }))
      .filter((x) => x.aumento > 0)
      .sort((a, b) => b.aumento - a.aumento);
    if (subidas[0]) frases.push(`O gasto que mais cresceu foi ${subidas[0].nome}: ${formatBRL(subidas[0].aumento)} a mais que em ${anterior.rotulo}.`);
  }

  const pe = e.pontoEquilibrio;
  if (pe)
    frases.push(
      `Para empatar, a clínica precisa faturar ${formatBRL(pe.faturamentoCentavos)}; está ${formatBRL(Math.abs(pe.folgaCentavos))} ${pe.folgaCentavos >= 0 ? "acima" : "abaixo"} disso.`,
    );

  if (anterior && rec > 0 && receita(anterior.secoes) > 0) {
    const mAtual = (margem(atual) / rec) * 100;
    const mAnt = (margem(anterior.secoes) / receita(anterior.secoes)) * 100;
    if (Math.abs(mAtual - mAnt) >= 3) frases.push(`A margem de contribuição foi de ${pct(mAtual)} (era ${pct(mAnt)} em ${anterior.rotulo}).`);
  }

  return frases.slice(0, MAX);
}
