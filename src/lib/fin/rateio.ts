/** Rateio por % ou valor e competência dividida em meses (B2; ARQUITETURA_BPO_FINANCEIRO.md §4.9 c/d).
 * Dinheiro em centavos inteiros, percentual em pontos-base (10000 = 100%). A soma fecha sempre,
 * pelo método do maior resto. */
import { formatBRL } from "./money";

export const BP = 10_000;

/** Divide `total` centavos conforme `pesos`, pelo maior resto: a soma bate sempre. */
export function dividir(total: number, pesos: number[]): number[] {
  const somaPesos = pesos.reduce((s, p) => s + p, 0);
  if (!pesos.length || somaPesos <= 0) throw new Error("Pesos somam zero");
  const brutos = pesos.map((p) => (total * p) / somaPesos);
  const partes = brutos.map(Math.floor);
  let sobra = total - partes.reduce((s, v) => s + v, 0);
  const ordem = brutos.map((b, i) => [b - Math.floor(b), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; sobra > 0; k++, sobra--) partes[ordem[k % ordem.length][1]] += 1;
  return partes;
}

export type LinhaRateio = { conta: string; centro: string | null; bp?: number | null; valor?: number | null };
export type LinhaRateada<L extends LinhaRateio = LinhaRateio> = L & { valorFinal: number };

/** Linhas com `valor` ficam fixas; linhas com `bp` dividem o que sobra. Lança erro se não fecha. */
export function ratear<L extends LinhaRateio>(total: number, linhas: L[]): LinhaRateada<L>[] {
  if (!linhas.length) throw new Error("Rateio sem linhas.");
  const fixas = linhas.filter((l) => l.valor != null);
  const pct = linhas.filter((l) => l.valor == null);
  for (const l of fixas) if (!Number.isSafeInteger(l.valor) || l.valor! <= 0) throw new Error("Valor de rateio inválido.");
  for (const l of pct) if (!Number.isInteger(l.bp) || l.bp! <= 0 || l.bp! > BP) throw new Error("Percentual de rateio inválido.");
  const somaFixos = fixas.reduce((s, l) => s + l.valor!, 0);
  const resto = total - somaFixos;
  if (resto < 0) throw new Error(`Valores fixos (${formatBRL(somaFixos)}) passam do total (${formatBRL(total)}).`);
  if (!pct.length) {
    if (resto !== 0) throw new Error(`Faltam ${formatBRL(resto)} para fechar o total.`);
    return linhas.map((l) => ({ ...l, valorFinal: l.valor! }));
  }
  const somaBp = pct.reduce((s, l) => s + l.bp!, 0);
  if (somaBp !== BP) throw new Error(`Percentuais somam ${(somaBp / 100).toLocaleString("pt-BR")}%, precisam somar 100%.`);
  if (resto === 0) throw new Error("Os valores fixos já fecham o total: tire as linhas em percentual.");
  const partes = dividir(resto, pct.map((l) => l.bp!));
  let i = 0;
  const saida = linhas.map((l) => ({ ...l, valorFinal: l.valor ?? partes[i++] }));
  if (saida.some((l) => l.valorFinal <= 0)) throw new Error("Uma linha do rateio ficou sem valor: aumente o percentual dela.");
  return saida;
}

/** Para a tela: o rateio pronto, ou a frase do que falta. */
export function previaRateio<L extends LinhaRateio>(total: number, linhas: L[]): { ok: true; linhas: LinhaRateada<L>[] } | { ok: false; erro: string } {
  try {
    return { ok: true, linhas: ratear(total, linhas) };
  } catch (e) {
    return { ok: false, erro: (e as Error).message };
  }
}

/** "2026-11" + 3 → "2027-02". */
export function mesMais(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export type Apropriacao = { competencia: string; valor: number; ajuste?: true };

/** Espalha `valor` por `meses` competências a partir de `inicio` (AAAA-MM). A parte que cairia
 * em mês fechado (antes de `primeiroMesAberto`) entra no primeiro mês aberto, como ajuste. */
export function apropriar(valor: number, meses: number, inicio: string, primeiroMesAberto: string | null = null): Apropriacao[] {
  if (!Number.isInteger(meses) || meses < 1 || meses > 60) throw new Error("Dividir a competência em 1 a 60 meses.");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(inicio)) throw new Error("Mês de início inválido.");
  const linhas: Apropriacao[] = dividir(valor, Array(meses).fill(1)).map((v, k) => ({ competencia: mesMais(inicio, k), valor: v }));
  if (!primeiroMesAberto) return linhas.filter((l) => l.valor > 0);
  const atraso = linhas.filter((l) => l.competencia < primeiroMesAberto).reduce((s, l) => s + l.valor, 0);
  const abertas = linhas.filter((l) => l.competencia >= primeiroMesAberto);
  if (atraso) {
    const alvo = abertas.find((l) => l.competencia === primeiroMesAberto);
    if (alvo) {
      alvo.valor += atraso;
      alvo.ajuste = true;
    } else abertas.unshift({ competencia: primeiroMesAberto, valor: atraso, ajuste: true });
  }
  return abertas.filter((l) => l.valor > 0);
}

/** Grade rateio × competência: o que vai para fin_titulo_apropriacoes. */
export function grade<L extends LinhaRateio>(total: number, linhas: L[], meses: number, inicio: string, primeiroMesAberto: string | null = null) {
  return ratear(total, linhas).flatMap((l, indice) =>
    apropriar(l.valorFinal, meses, inicio, primeiroMesAberto).map((a) => ({ indice, conta: l.conta, centro: l.centro, ...a })),
  );
}
