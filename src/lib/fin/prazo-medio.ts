/** Prazo médio real (Fatia 4c, docs/plano-fatia4-relatorios.md): quantos dias a clínica leva para
 * pagar e para receber, e quanto atrasa sobre o vencimento. Médias ponderadas pelo valor
 * quitado (baixa parcial conta pelo que foi baixado). Puro. */
import { daysBetween } from "./open-items";

export type Quitacao = { chave: string; nome: string; emissao: string; vencimento: string; pagoEm: string; centavos: number };

/** Abaixo disto a "média" seria de uma ou duas contas: mostra "poucos dados". */
export const MINIMO_QUITACOES = 3;

function medias(itens: Quitacao[]) {
  const centavos = itens.reduce((s, i) => s + i.centavos, 0);
  const pond = (f: (i: Quitacao) => number) => (centavos > 0 ? Math.round(itens.reduce((s, i) => s + f(i) * i.centavos, 0) / centavos) : null);
  return {
    quitacoes: itens.length,
    centavos,
    prazoDias: pond((i) => daysBetween(i.emissao, i.pagoEm)),
    atrasoDias: pond((i) => daysBetween(i.vencimento, i.pagoEm)),
  };
}

export function prazoMedio(entrada: Quitacao[]) {
  const itens = entrada.filter((i) => i.centavos > 0);
  const geral = medias(itens);
  const poucosDados = itens.length < MINIMO_QUITACOES;
  const grupos = new Map<string, Quitacao[]>();
  for (const i of itens) grupos.set(i.chave, [...(grupos.get(i.chave) ?? []), i]);
  const porContato = [...grupos.values()]
    .map((g) => ({ chave: g[0].chave, nome: g[0].nome, ...medias(g) }))
    .sort((a, b) => b.centavos - a.centavos || a.nome.localeCompare(b.nome));
  return { ...geral, ...(poucosDados ? { prazoDias: null, atrasoDias: null } : {}), poucosDados, porContato };
}

/** Prazo de recebimento − de pagamento. Positivo = paga antes de receber (financia com o caixa). */
export function cicloFinanceiro(recebimentoDias: number | null, pagamentoDias: number | null): number | null {
  return recebimentoDias === null || pagamentoDias === null ? null : recebimentoDias - pagamentoDias;
}
