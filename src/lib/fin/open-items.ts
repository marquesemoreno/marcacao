/** Saldo em aberto por vencimento (títulos a receber "R" e a pagar "P"), a matéria-prima
 * do aging e da projeção de caixa. Vem da ponte do ERP (só leitura) e, na Fase 2, das
 * parcelas do próprio Conecta. Datas "AAAA-MM-DD"; dinheiro em centavos. */
export type OpenItem = {
  vencimento: string;
  tipo: "R" | "P";
  saldoCentavos: number;
  titulos: number;
};

const DAY = 86_400_000;
const toUtc = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`);

/** Dias de `de` até `ate` (positivo se `ate` vem depois). */
export function daysBetween(de: string, ate: string): number {
  return Math.round((toUtc(ate) - toUtc(de)) / DAY);
}

export function addDays(ymd: string, days: number): string {
  return new Date(toUtc(ymd) + days * DAY).toISOString().slice(0, 10);
}

/** Segunda-feira da semana da data. */
export function mondayOf(ymd: string): string {
  const weekday = new Date(toUtc(ymd)).getUTCDay(); // 0 = domingo
  return addDays(ymd, -((weekday + 6) % 7));
}

const YMD = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Reais (número da ponte, com o ruído de float) → centavos inteiros. */
function reaisToCentavos(reais: number): number {
  return Math.round(Number((reais * 100).toFixed(6)));
}

/** Linhas da ponte [vencimento, "R"|"P", saldo em reais, títulos] → OpenItem.
 * Linha quebrada é descartada e contada (a tela avisa), nunca somada. */
export function parseBridgeOpenItems(linhas: unknown[]): { itens: OpenItem[]; descartadas: number } {
  const itens: OpenItem[] = [];
  let descartadas = 0;
  for (const linha of linhas) {
    const [vencimento, tipo, saldo, titulos] = Array.isArray(linha) ? linha : [];
    const ok =
      typeof vencimento === "string" &&
      YMD.test(vencimento) &&
      (tipo === "R" || tipo === "P") &&
      typeof saldo === "number" &&
      Number.isFinite(saldo) &&
      Number.isInteger(titulos);
    if (!ok) {
      descartadas++;
      continue;
    }
    itens.push({ vencimento, tipo, saldoCentavos: reaisToCentavos(saldo), titulos: titulos as number });
  }
  return { itens, descartadas };
}
