/** Relatório ao consultor (carteira do BPO): somas puras do mês de um cliente. */
import { caixaDiario, type MovDia } from "./caixa-diario";
import { leituraGerencial } from "./dre-leituras";
import type { OpenItem } from "./open-items";

type Secao = { codigo: string; centavos: number };

/** Gastos saem positivos; o operacional para antes do resultado financeiro e do IR. */
export function resultadoResumido(secoes: Secao[]) {
  const [receita, variaveis, , fixos, operacional] = leituraGerencial(secoes);
  return { faturamentoCentavos: receita.centavos, variavelCentavos: 0 - variaveis.centavos, fixoCentavos: 0 - fixos.centavos, operacionalCentavos: operacional.centavos };
}

/** Mesma régua do "Caixa dia a dia" (sem transferência), somada por mês. */
export function caixaPorMes(movs: MovDia[], meses: string[]) {
  const { dias } = caixaDiario(movs, "2000-01-01", "2000-01-01");
  return meses.map((mes) => {
    const doMes = dias.filter((d) => d.data.startsWith(mes));
    const entrouCentavos = doMes.reduce((s, d) => s + d.entrouCentavos, 0);
    const saiuCentavos = doMes.reduce((s, d) => s + d.saiuCentavos, 0);
    return { mes, entrouCentavos, saiuCentavos, saldoCentavos: entrouCentavos - saiuCentavos };
  });
}

/** Pago e recebido das contas do Conecta no mês. O estorno vem com sinal trocado e abate. */
export function baixadoNoMes(movs: { data: string; natureza: string | null; valorCentavos: number }[], mes: string) {
  const soma = (n: string) => movs.reduce((s, m) => s + (m.natureza === n && m.data.startsWith(mes) ? m.valorCentavos : 0), 0);
  return { pagoCentavos: 0 - soma("PAGAR"), recebidoCentavos: soma("RECEBER") };
}

export type Abertos = { quantidade: number; centavos: number; atrasadas: number; atrasadoCentavos: number };

function somarAbertos(itens: { vencimento: string; centavos: number; quantidade: number }[], hoje: string): Abertos {
  const r: Abertos = { quantidade: 0, centavos: 0, atrasadas: 0, atrasadoCentavos: 0 };
  for (const i of itens) {
    r.quantidade += i.quantidade;
    r.centavos += i.centavos;
    if (i.vencimento < hoje) {
      r.atrasadas += i.quantidade;
      r.atrasadoCentavos += i.centavos;
    }
  }
  return r;
}

export function abertosDoConecta(parcelas: { natureza: string; vencimento: string; valorCentavos: number; quitadoCentavos: number }[], hoje: string) {
  const de = (n: string) => somarAbertos(parcelas.filter((p) => p.natureza === n && p.valorCentavos > p.quitadoCentavos).map((p) => ({ vencimento: p.vencimento, centavos: p.valorCentavos - p.quitadoCentavos, quantidade: 1 })), hoje);
  return { pagar: de("PAGAR"), receber: de("RECEBER") };
}

export function abertosDoErp(itens: OpenItem[], hoje: string) {
  const de = (t: "R" | "P") => somarAbertos(itens.filter((i) => i.tipo === t).map((i) => ({ vencimento: i.vencimento, centavos: i.saldoCentavos, quantidade: i.titulos })), hoje);
  return { pagar: de("P"), receber: de("R") };
}
