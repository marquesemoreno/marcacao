/** Fluxo de caixa na escada da margem de contribuição (Prioridade 2, item 12): o dinheiro que
 * de fato entrou e saiu no mês (movimentos do Conecta), classificado pelo plano de contas.
 * Recebimentos − variáveis = margem − fixos = saldo operacional ± o resto = resultado de caixa.
 * Valores com sinal do banco (+ entrou, − saiu). Transferência entre contas não entra. */
import type { DreGroup } from "./chart-of-accounts";

export type ParteCaixa = { movimentoId: string; data: string; descricao: string | null; conta: string; grupo: DreGroup | null; valorCentavos: number };
export type DegrauCaixa = { chave: string; rotulo: string; centavos: number; subtotal: boolean; itens: ParteCaixa[]; externo?: boolean };

type Mov = { id: string; data: string; descricao: string | null; tipo: string; valorCentavos: number };
type Rateio = { conta: string; grupo: DreGroup; valorCentavos: number };

/** Um movimento em partes classificadas: a baixa segue o rateio da conta paga (proporcional, a
 * sobra de centavos na última linha); tarifa é resultado financeiro; transferência some. */
export function partesDoMovimento(m: Mov, rateio: Rateio[]): ParteCaixa[] {
  const base = { movimentoId: m.id, data: m.data, descricao: m.descricao };
  if (m.tipo === "TRANSFERENCIA") return [];
  if (m.tipo === "TARIFA") return [{ ...base, conta: "Tarifas bancárias", grupo: "RESULTADO_FINANCEIRO", valorCentavos: m.valorCentavos }];
  const total = rateio.reduce((s, r) => s + Math.abs(r.valorCentavos), 0);
  if (!rateio.length || total === 0) return [{ ...base, conta: "Sem conta do plano", grupo: null, valorCentavos: m.valorCentavos }];
  let usado = 0;
  return rateio.map((r, i) => {
    const v = i === rateio.length - 1 ? m.valorCentavos - usado : Math.round((m.valorCentavos * Math.abs(r.valorCentavos)) / total);
    usado += v;
    return { ...base, conta: r.conta, grupo: r.grupo, valorCentavos: v };
  });
}

const VARIAVEIS = new Set<DreGroup>(["DEDUCAO", "CUSTO_DIRETO"]);
const FIXOS = new Set<DreGroup>(["DESPESA_PESSOAL", "DESPESA_OCUPACAO", "DESPESA_ADMIN", "DESPESA_MARKETING"]);
const FINANCEIRO = new Set<DreGroup>(["RESULTADO_FINANCEIRO", "IMPOSTO_LUCRO"]);

export function escadaCaixa(partes: ParteCaixa[], opts: { recebidoExternoCentavos?: number | null } = {}): DegrauCaixa[] {
  const de = (f: (g: DreGroup | null) => boolean) => partes.filter((p) => p.grupo !== "TRANSFERENCIA" && f(p.grupo));
  const soma = (xs: ParteCaixa[]) => xs.reduce((s, p) => s + p.valorCentavos, 0);
  const linha = (chave: string, rotulo: string, itens: ParteCaixa[]): DegrauCaixa => ({ chave, rotulo, centavos: soma(itens), subtotal: false, itens });
  const sub = (chave: string, rotulo: string, centavos: number): DegrauCaixa => ({ chave, rotulo, centavos, subtotal: true, itens: [] });

  let receb = linha("recebimentos", "Recebimentos", de((g) => g === "RECEITA_BRUTA"));
  if (receb.itens.length === 0 && opts.recebidoExternoCentavos) receb = { ...receb, centavos: opts.recebidoExternoCentavos, externo: true };
  const variaveis = linha("variaveis", "(−) Gastos variáveis", de((g) => !!g && VARIAVEIS.has(g)));
  const margem = receb.centavos + variaveis.centavos;
  const fixos = linha("fixos", "(−) Gastos fixos", de((g) => !!g && FIXOS.has(g)));
  const operacional = margem + fixos.centavos;
  const financeiro = linha("financeiro", "(±) Financeiro e impostos", de((g) => !!g && FINANCEIRO.has(g)));
  const naoOper = linha("nao-operacional", "(±) Não operacional", de((g) => g === "NAO_OPERACIONAL"));
  const semClasse = linha("sem-classificacao", "(±) Sem classificação", de((g) => g === null));

  const resto = [financeiro, naoOper, semClasse].filter((d) => d.chave === "financeiro" || d.itens.length > 0);
  return [
    receb,
    variaveis,
    sub("margem", "= Margem de contribuição", margem),
    fixos,
    sub("operacional", "= Saldo operacional", operacional),
    ...resto,
    sub("resultado", "= Resultado de caixa do mês", operacional + resto.reduce((s, d) => s + d.centavos, 0)),
  ];
}
