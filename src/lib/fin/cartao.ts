/** Cartão de crédito da empresa (2d): em que fatura cai a compra e quais faturas estão abertas. */

const DIA = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const okDia = (d: number) => Number.isInteger(d) && d >= 1 && d <= 28;

/** Vencimento da fatura em que a compra entra. Comprou no dia do fechamento ou depois: fatura seguinte. */
export function vencimentoFatura(compra: string, fechamentoDia: number, vencimentoDia: number): string | null {
  const m = DIA.exec(compra);
  if (!m || !okDia(fechamentoDia) || !okDia(vencimentoDia)) return null;
  // Mês (base 0) em que a fatura fecha; Date.UTC ajeita a virada de ano.
  const fecha = Number(m[2]) - 1 + (Number(m[3]) >= fechamentoDia ? 1 : 0);
  const vence = fecha + (vencimentoDia > fechamentoDia ? 0 : 1);
  return new Date(Date.UTC(Number(m[1]), vence, vencimentoDia)).toISOString().slice(0, 10);
}

type ItemFatura = { id: string; cartaoId: string | null; vencimento: string | null; etapa: string; faltaCentavos: number; podePagar: boolean };

/** Faturas abertas por cartão e vencimento, da mais próxima para a mais distante. */
export function agruparFaturas<T extends ItemFatura>(titulos: T[]) {
  const mapa = new Map<string, { cartaoId: string; vencimento: string; itens: T[]; totalCentavos: number; aguardando: number }>();
  for (const t of titulos) {
    if (!t.cartaoId || !t.vencimento || t.etapa === "CANCELADO" || t.faltaCentavos <= 0) continue;
    const k = `${t.vencimento}|${t.cartaoId}`;
    const f = mapa.get(k) ?? { cartaoId: t.cartaoId, vencimento: t.vencimento, itens: [], totalCentavos: 0, aguardando: 0 };
    f.itens.push(t);
    f.totalCentavos += t.faltaCentavos;
    if (!t.podePagar) f.aguardando++;
    mapa.set(k, f);
  }
  return [...mapa.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, f]) => f);
}
