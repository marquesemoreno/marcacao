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

/** Data "AAAA-MM-DD" que existe de verdade (descarta 2026-13-01 e datas como 8025 do sistema). */
const ymdOk = (v: unknown): v is string =>
  typeof v === "string" && /^(19|20)\d\d-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v;
const reais = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) : null);

/** numero = nº da guia (CPS1.CODIGOCPS) / da marcação no sistema da clínica, para a faturista achar. */
export type GuiaSemLote = { data: string; convenio: string; centavos: number; numero?: number | null };
export type ChegouSemGuia = { data: string; convenio: string; numero?: number | null };
const numeroOk = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);

/** Resposta da ponte GET /api/faturamento/convenios (CLIENTES/SANTA CLARA/index.js). Linhas
 * fora do formato são descartadas e contadas; formato errado no todo devolve null. */
export function parseBridgeConvenios(raw: unknown) {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.lotes) || !Array.isArray(o.guiasSemLote) || !Array.isArray(o.chegouSemGuia)) return null;
  const nomes = (o.convenios && typeof o.convenios === "object" ? o.convenios : {}) as Record<string, unknown>;
  const nome = (id: unknown) => {
    const n = nomes[String(id)];
    return typeof n === "string" && n.trim() ? n.trim() : `Convênio ${String(id)}`;
  };
  let descartadas = 0;
  const lotes: ConvenioReceivable[] = [];
  for (const l of o.lotes) {
    const [, conv, fechado, venc, total, recebido, glosa, recebidoEm] = Array.isArray(l) ? l : [];
    const ap = reais(total);
    if (!ymdOk(fechado) || !ymdOk(venc) || ap === null || ap <= 0) {
      descartadas++;
      continue;
    }
    lotes.push({
      convenio: nome(conv),
      emissao: fechado,
      vencimento: venc,
      prazoDias: null,
      apresentadoCentavos: ap,
      recebidoCentavos: reais(recebido) ?? 0,
      quitadoEm: ymdOk(recebidoEm) ? recebidoEm : null,
      glosaInformadaCentavos: reais(glosa),
    });
  }
  const guiasSemLote: GuiaSemLote[] = [];
  for (const g of o.guiasSemLote) {
    const [data, conv, valor, numero] = Array.isArray(g) ? g : [];
    const c = reais(valor);
    if (!ymdOk(data) || c === null || c <= 0) descartadas++;
    else guiasSemLote.push({ data, convenio: nome(conv), centavos: c, numero: numeroOk(numero) });
  }
  const chegouSemGuia: ChegouSemGuia[] = [];
  for (const m of o.chegouSemGuia) {
    const [data, conv, numero] = Array.isArray(m) ? m : [];
    if (!ymdOk(data)) descartadas++;
    else chegouSemGuia.push({ data, convenio: nome(conv), numero: numeroOk(numero) });
  }
  return { lotes, guiasSemLote, chegouSemGuia, descartadas };
}

/** Guia sem lote há mais que isso = provável não enviada (os lotes fecham por mês). */
export const GUIA_NAO_ENVIADA_DIAS = 45;
/** A ponte procura a guia até 7 dias depois da chegada; antes disso ainda pode aparecer. */
const JANELA_GUIA_DIAS = 7;

export type BillingGap = {
  convenio: string;
  naoEnviadas: number;
  naoEnviadasCentavos: number;
  maisAntiga: string | null;
  aguardando: number;
  aguardandoCentavos: number;
  chegouSemGuia: number;
  /** As não enviadas e as chegadas sem guia, da mais antiga para a mais nova. */
  guias: { data: string; centavos: number; numero: number | null }[];
  chegadas: { data: string; numero: number | null }[];
};

/** Conferência de faturamento: guia que não foi para lote e atendimento que não virou guia. */
export function summarizeBillingGaps(guias: GuiaSemLote[], chegadas: ChegouSemGuia[], hoje: string) {
  const by = new Map<string, BillingGap>();
  const get = (convenio: string) => {
    let s = by.get(convenio);
    if (!s) by.set(convenio, (s = { convenio, naoEnviadas: 0, naoEnviadasCentavos: 0, maisAntiga: null, aguardando: 0, aguardandoCentavos: 0, chegouSemGuia: 0, guias: [], chegadas: [] }));
    return s;
  };
  for (const g of guias) {
    const s = get(g.convenio);
    if (daysBetween(g.data, hoje) > GUIA_NAO_ENVIADA_DIAS) {
      s.naoEnviadas++;
      s.naoEnviadasCentavos += g.centavos;
      if (!s.maisAntiga || g.data < s.maisAntiga) s.maisAntiga = g.data;
      s.guias.push({ data: g.data, centavos: g.centavos, numero: g.numero ?? null });
    } else {
      s.aguardando++;
      s.aguardandoCentavos += g.centavos;
    }
  }
  for (const c of chegadas) {
    if (daysBetween(c.data, hoje) <= JANELA_GUIA_DIAS) continue;
    const s = get(c.convenio);
    s.chegouSemGuia++;
    s.chegadas.push({ data: c.data, numero: c.numero ?? null });
  }
  for (const s of by.values()) {
    s.guias.sort((a, b) => a.data.localeCompare(b.data));
    s.chegadas.sort((a, b) => a.data.localeCompare(b.data));
  }
  const convenios = [...by.values()]
    .filter((s) => s.naoEnviadas + s.aguardando + s.chegouSemGuia > 0)
    .sort((a, b) => b.naoEnviadasCentavos - a.naoEnviadasCentavos || b.chegouSemGuia - a.chegouSemGuia);
  return {
    convenios,
    totais: {
      naoEnviadas: convenios.reduce((t, c) => t + c.naoEnviadas, 0),
      naoEnviadasCentavos: convenios.reduce((t, c) => t + c.naoEnviadasCentavos, 0),
      chegouSemGuia: convenios.reduce((t, c) => t + c.chegouSemGuia, 0),
    },
  };
}
