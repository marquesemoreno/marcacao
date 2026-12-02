/** Conta recorrente ("repetir todo mês até…"): a primeira conta é a cabeça da série; as cópias
 * nascem com origem RECORRENCIA e origemId "<id da primeira>#<nº>". Sem tabela nova: a série é
 * lida dessas chaves. Cada cópia segue a própria aprovação e o próprio pagamento. */

export const MAX_REPETICOES = 36;
export const ORIGEM_RECORRENCIA = "RECORRENCIA";

const DIA = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

const pad = (n: number) => String(n).padStart(2, "0");
const mesMais = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
};
/** Mesmo dia n meses depois; dia que não existe no mês vira o último (31/01 → 28/02 → 31/03). */
const diaMais = (ymd: string, n: number) => {
  const dia = Number(ymd.slice(8, 10));
  const ym = mesMais(ymd.slice(0, 7), n);
  const [y, m] = ym.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${pad(Math.min(dia, ultimo))}`;
};
const mesesEntre = (de: string, ate: string) => {
  const [y1, m1] = de.split("-").map(Number);
  const [y2, m2] = ate.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
};

export type DataRecorrencia = { numero: number; vencimento: string; emissao: string; competencia: string };

/** Datas de cada conta da série, da primeira até o mês "ate" (mês do vencimento). */
export function datasRecorrencia(e: { vencimento: string; emissao: string; competencia: string; ate: string }): { ok: true; datas: DataRecorrencia[] } | { ok: false; erro: string } {
  if (!DIA.test(e.vencimento) || !DIA.test(e.emissao) || !MES.test(e.competencia)) return { ok: false, erro: "Datas da conta no formato certo." };
  if (!MES.test(e.ate)) return { ok: false, erro: "Escolha até que mês a conta se repete." };
  const n = mesesEntre(e.vencimento.slice(0, 7), e.ate) + 1;
  if (n < 2) return { ok: false, erro: "O último mês da repetição precisa ser depois do primeiro vencimento." };
  if (n > MAX_REPETICOES) return { ok: false, erro: `Repita no máximo ${MAX_REPETICOES} meses de uma vez.` };
  return {
    ok: true,
    datas: Array.from({ length: n }, (_, k) => ({
      numero: k + 1,
      vencimento: diaMais(e.vencimento, k),
      emissao: diaMais(e.emissao, k),
      competencia: mesMais(e.competencia, k),
    })),
  };
}

export const chaveRecorrencia = (serieId: string, numero: number) => `${serieId}#${numero}`;

export function lerChaveRecorrencia(origemId: string | null | undefined): { serieId: string; numero: number } | null {
  const m = /^(.+)#(\d+)$/.exec(origemId ?? "");
  return m ? { serieId: m[1], numero: Number(m[2]) } : null;
}

const PARAVEIS = new Set(["RASCUNHO", "AGUARDANDO_APROVACAO", "REJEITADO", "APROVADO", "AGENDADO"]);
/** Parar a série cancela as contas que ainda não foram pagas. */
export const podeParar = (etapa: string) => PARAVEIS.has(etapa);

export type TituloSerie = { id: string; origem: string; origemId: string | null; descricao: string; contraparte: string | null; valorCentavos: number; vencimento: string; etapa: string; temBaixa: boolean };
export type Serie = {
  serieId: string;
  descricao: string;
  contraparte: string | null;
  valorCentavos: number;
  total: number;
  pagas: number;
  primeiroVencimento: string;
  ultimoVencimento: string;
  proximoVencimento: string | null;
  /** Contas que "Parar a repetição" cancela: futuras, sem pagamento. */
  paraParar: string[];
};

const PAGO = new Set(["PAGO", "CONCILIADO"]);

/** Séries ainda vivas (com alguma conta a pagar), pela próxima a vencer. */
export function resumirSeries(titulos: TituloSerie[], hoje: string): Serie[] {
  const copias = new Map<string, { numero: number; t: TituloSerie }[]>();
  for (const t of titulos) {
    if (t.origem !== ORIGEM_RECORRENCIA) continue;
    const k = lerChaveRecorrencia(t.origemId);
    if (!k) continue;
    copias.set(k.serieId, [...(copias.get(k.serieId) ?? []), { numero: k.numero, t }]);
  }
  const porId = new Map(titulos.map((t) => [t.id, t]));
  const series: Serie[] = [];
  for (const [serieId, lista] of copias) {
    const cabeca = porId.get(serieId);
    const todas = [...(cabeca ? [{ numero: 1, t: cabeca }] : []), ...lista].sort((a, b) => a.numero - b.numero).map((x) => x.t);
    const vivas = todas.filter((t) => t.etapa !== "CANCELADO");
    const aPagar = vivas.filter((t) => !PAGO.has(t.etapa));
    if (!aPagar.length) continue;
    const ref = todas[0];
    const venc = vivas.map((t) => t.vencimento).sort();
    series.push({
      serieId,
      descricao: ref.descricao,
      contraparte: ref.contraparte,
      valorCentavos: ref.valorCentavos,
      total: vivas.length,
      pagas: vivas.length - aPagar.length,
      primeiroVencimento: venc[0],
      ultimoVencimento: venc[venc.length - 1],
      proximoVencimento: aPagar.map((t) => t.vencimento).sort()[0] ?? null,
      paraParar: vivas.filter((t) => podeParar(t.etapa) && !t.temBaixa && t.vencimento >= hoje).map((t) => t.id),
    });
  }
  return series.sort((a, b) => (a.proximoVencimento ?? "9").localeCompare(b.proximoVencimento ?? "9"));
}
