/** Idade dos vencidos (aging): quanto está vencido e há quanto tempo, por lado. */
import { daysBetween, type OpenItem } from "./open-items";

export type AgingBucket = { faixa: string; centavos: number; titulos: number };
export type Aging = { receber: AgingBucket[]; pagar: AgingBucket[] };

const FAIXAS: [string, number][] = [
  ["1–30", 30],
  ["31–60", 60],
  ["61–90", 90],
  ["91–180", 180],
  ["180+", Infinity],
];

/** Só entra o que venceu antes de hoje (vence hoje ainda não está vencido). */
export function agingBuckets(itens: OpenItem[], hoje: string): Aging {
  const empty = () => FAIXAS.map(([faixa]) => ({ faixa, centavos: 0, titulos: 0 }));
  const aging: Aging = { receber: empty(), pagar: empty() };
  for (const it of itens) {
    const dias = daysBetween(it.vencimento, hoje);
    if (dias < 1) continue;
    const idx = FAIXAS.findIndex(([, max]) => dias <= max);
    const bucket = (it.tipo === "R" ? aging.receber : aging.pagar)[idx];
    bucket.centavos += it.saldoCentavos;
    bucket.titulos += it.titulos;
  }
  return aging;
}
