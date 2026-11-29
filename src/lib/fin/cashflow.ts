/** Projeção de caixa por semana (prévia das 13 semanas): o que vence a receber e a pagar
 * de hoje em diante. O já vencido fica de fora (está no aging) — não dá para contar que
 * entra na data certa. */
import { addDays, mondayOf, type OpenItem } from "./open-items";

export type WeekProjection = {
  inicio: string;
  fim: string;
  receberCentavos: number;
  pagarCentavos: number;
  /** receber − pagar da semana. */
  saldoCentavos: number;
  /** Soma dos saldos desde a primeira semana (não inclui o saldo do banco). */
  acumuladoCentavos: number;
};

export function weeklyProjection(itens: OpenItem[], hoje: string, semanas = 13): WeekProjection[] {
  const primeira = mondayOf(hoje);
  const weeks: WeekProjection[] = Array.from({ length: semanas }, (_, i) => ({
    inicio: addDays(primeira, 7 * i),
    fim: addDays(primeira, 7 * i + 6),
    receberCentavos: 0,
    pagarCentavos: 0,
    saldoCentavos: 0,
    acumuladoCentavos: 0,
  }));
  for (const it of itens) {
    if (it.vencimento < hoje) continue;
    const week = weeks.find((w) => it.vencimento >= w.inicio && it.vencimento <= w.fim);
    if (!week) continue;
    if (it.tipo === "R") week.receberCentavos += it.saldoCentavos;
    else week.pagarCentavos += it.saldoCentavos;
  }
  let acumulado = 0;
  for (const w of weeks) {
    w.saldoCentavos = w.receberCentavos - w.pagarCentavos;
    acumulado += w.saldoCentavos;
    w.acumuladoCentavos = acumulado;
  }
  return weeks;
}
