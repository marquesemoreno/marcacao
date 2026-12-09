/** Glosa e atraso dos convênios (plano docs/plano-glosa-convenios.md, 09/12/2026). Puro —
 * testado em convenios.test.ts. Uma linha = um título/lote a receber de um convênio, venha do
 * Financeiro do Conecta ou da ponte. Dinheiro em centavos; datas "AAAA-MM-DD". */
import { addDays, daysBetween } from "./open-items";

export type ConvenioReceivable = {
  convenio: string;
  emissao: string;
  /** Vencimento da parcela (usado quando o convênio não tem prazo cadastrado). */
  vencimento: string;
  /** Prazo de recebimento do contrato, em dias a partir da emissão. */
  prazoDias: number | null;
  apresentadoCentavos: number;
  recebidoCentavos: number;
  /** Data da quitação (o convênio pagou e o título fechou); null = ainda em aberto. */
  quitadoEm: string | null;
  /** Glosa lançada pela clínica; null = não lançou. */
  glosaInformadaCentavos: number | null;
};

const FAIXAS: [string, number][] = [
  ["1–30", 30],
  ["31–60", 60],
  ["61–90", 90],
  ["90+", Infinity],
];

/** Vencimento real: prazo do contrato a partir da emissão; sem prazo, o da parcela. */
export function convenioDueDate(r: ConvenioReceivable): string {
  return r.prazoDias != null && r.prazoDias >= 0 ? addDays(r.emissao, r.prazoDias) : r.vencimento;
}

export type ConvenioSummary = {
  convenio: string;
  apresentadoCentavos: number;
  recebidoCentavos: number;
  glosaInformadaCentavos: number;
  /** Quitado com menos do que apresentou, descontada a glosa lançada: "provável glosa". */
  pagoAMenosCentavos: number;
  noPrazoCentavos: number;
  atrasadoCentavos: number;
  faixas: { faixa: string; centavos: number }[];
  /** (glosa + pago a menos) ÷ apresentado, só dos quitados; null sem nada quitado. */
  perdaPct: number | null;
};

export function summarizeConvenios(rows: ConvenioReceivable[], hoje: string, periodo?: { from: string; to: string }) {
  const by = new Map<string, ConvenioSummary & { quitadoApresentado: number }>();
  let perdaNoPeriodoCentavos = 0;

  for (const r of rows) {
    let s = by.get(r.convenio);
    if (!s) {
      s = {
        convenio: r.convenio,
        apresentadoCentavos: 0,
        recebidoCentavos: 0,
        glosaInformadaCentavos: 0,
        pagoAMenosCentavos: 0,
        noPrazoCentavos: 0,
        atrasadoCentavos: 0,
        faixas: FAIXAS.map(([faixa]) => ({ faixa, centavos: 0 })),
        perdaPct: null,
        quitadoApresentado: 0,
      };
      by.set(r.convenio, s);
    }
    s.apresentadoCentavos += r.apresentadoCentavos;
    s.recebidoCentavos += r.recebidoCentavos;

    if (r.quitadoEm) {
      // Lote pago: o que faltou é glosa lançada ou, sem lançamento, pago a menos.
      const glosa = r.glosaInformadaCentavos ?? 0;
      const aMenos = Math.max(0, r.apresentadoCentavos - r.recebidoCentavos - glosa);
      s.glosaInformadaCentavos += glosa;
      s.pagoAMenosCentavos += aMenos;
      s.quitadoApresentado += r.apresentadoCentavos;
      if (periodo && r.quitadoEm >= periodo.from && r.quitadoEm <= periodo.to) perdaNoPeriodoCentavos += glosa + aMenos;
      continue;
    }

    const saldo = Math.max(0, r.apresentadoCentavos - r.recebidoCentavos);
    const dias = daysBetween(convenioDueDate(r), hoje);
    if (dias < 1) {
      s.noPrazoCentavos += saldo;
    } else {
      s.atrasadoCentavos += saldo;
      s.faixas[FAIXAS.findIndex(([, max]) => dias <= max)].centavos += saldo;
    }
  }

  const convenios: ConvenioSummary[] = [...by.values()]
    .map(({ quitadoApresentado, ...s }) => ({
      ...s,
      perdaPct: quitadoApresentado > 0 ? Math.round(((s.glosaInformadaCentavos + s.pagoAMenosCentavos) / quitadoApresentado) * 1000) / 10 : null,
    }))
    .sort((a, b) => b.atrasadoCentavos - a.atrasadoCentavos || b.apresentadoCentavos - a.apresentadoCentavos);

  const sum = (k: "apresentadoCentavos" | "recebidoCentavos" | "atrasadoCentavos") => convenios.reduce((t, c) => t + c[k], 0);
  return {
    convenios,
    totais: { apresentadoCentavos: sum("apresentadoCentavos"), recebidoCentavos: sum("recebidoCentavos"), atrasadoCentavos: sum("atrasadoCentavos"), perdaNoPeriodoCentavos },
  };
}
