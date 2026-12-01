/** Leitura do XML da NFS-e nacional e conferência nota a nota da reforma (CBS/IBS) — F3.
 *
 * Estrutura conforme o XSD oficial (tiposComplexos_v1.01.xsd, publicado no repositório da Receita):
 * - infNFSe/IBSCBS: base (vBC), alíquotas e reduções por ente, e totais (totCIBS);
 * - infNFSe/DPS/infDPS/IBSCBS/valores/trib/gIBSCBS: CST e cClassTrib;
 * - infNFSe/DPS/infDPS/serv/cServ: cNBS e cTribNac (item da lista do ISS: 040301 → 4.03).
 * Centavos e pontos-base (BP = 10.000). Ver ARQUITETURA_BPO_FINANCEIRO.md §5.8. */
import { XMLParser } from "fast-xml-parser";
import { conferirServico, type Achado, type TabelasConferencia } from "./fiscal-conferencia";

const BP = 10_000;
type Vigencia = { inicio: string; fim: string | null };
type Tributo = "CBS" | "IBS_UF" | "IBS_MUN";
const TRIBUTOS: Tributo[] = ["CBS", "IBS_UF", "IBS_MUN"];
const ROTULO: Record<Tributo, string> = { CBS: "CBS", IBS_UF: "IBS estadual", IBS_MUN: "IBS municipal" };

export type NotaLida = {
  modelo: "NFSE";
  chave: string;
  numero: string | null;
  emissao: string;
  competencia: string | null;
  prestadorDocumento: string | null;
  /** PF | PJ | EXTERIOR | null. CPF e nome de pessoa física não são guardados (LGPD). */
  tomadorTipo: "PF" | "PJ" | "EXTERIOR" | null;
  tomadorDocumento: string | null;
  tomadorNome: string | null;
  descricao: string | null;
  nbs: string | null;
  itemLc116: string | null;
  valorServicoCentavos: number;
  issCentavos: number;
  issRetido: boolean;
  temGrupoIbsCbs: boolean;
  cst: string | null;
  cclasstrib: string | null;
  baseCentavos: number;
  cbsCentavos: number;
  ibsUfCentavos: number;
  ibsMunCentavos: number;
  aliquotaCbsBp: number | null;
  aliquotaIbsUfBp: number | null;
  aliquotaIbsMunBp: number | null;
  reducaoCbsBp: number | null;
  reducaoIbsUfBp: number | null;
  reducaoIbsMunBp: number | null;
};

// ───────────── Leitura ─────────────

type No = Record<string, unknown>;
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  parseTagValue: false, // códigos com zero à esquerda (000001, 040301) ficam como texto
  parseAttributeValue: false,
  processEntities: true, // só as entidades padrão (&amp;): DOCTYPE é recusado antes
  trimValues: true,
});

const filho = (n: unknown, ...caminho: string[]): unknown => {
  let atual = n;
  for (const k of caminho) {
    if (atual == null || typeof atual !== "object") return undefined;
    atual = (atual as No)[k];
    if (Array.isArray(atual)) atual = atual[0];
  }
  return atual;
};
const texto = (n: unknown, ...caminho: string[]): string | null => {
  const v = filho(n, ...caminho);
  if (v == null) return null;
  if (typeof v === "object") {
    const t = (v as No)["#text"];
    return t == null ? null : String(t).trim() || null;
  }
  return String(v).trim() || null;
};
/** "300.00" → 30000. Decimal da NFS-e usa ponto. */
const centavos = (s: string | null) => (s ? Math.round(Number(s) * 100) : 0);
/** Percentual com 2 casas ("0.90", "60.00") → pontos-base (90, 6000). */
const bp = (s: string | null) => (s == null ? null : Math.round(Number(s) * 100));

function acharInfNfse(n: unknown, achados: No[]) {
  if (Array.isArray(n)) for (const x of n) acharInfNfse(x, achados);
  else if (n && typeof n === "object") {
    for (const [k, v] of Object.entries(n as No)) {
      if (k === "infNFSe") (Array.isArray(v) ? v : [v]).forEach((x) => achados.push(x as No));
      else if (!k.startsWith("@_")) acharInfNfse(v, achados);
    }
  }
}

/** Lê todas as NFS-e nacionais de um XML (uma nota ou um lote). Outros documentos são ignorados. */
export function lerNfses(xml: string): NotaLida[] {
  if (/<!DOCTYPE/i.test(xml)) throw new Error("XML com DOCTYPE não é aceito.");
  const infs: No[] = [];
  acharInfNfse(parser.parse(xml), infs);
  return infs.map(lerInf).filter((n): n is NotaLida => !!n);
}

function lerInf(inf: No): NotaLida | null {
  const id = texto(inf, "@_Id");
  const dps = filho(inf, "DPS", "infDPS");
  const emissao = (texto(dps, "dhEmi") ?? texto(inf, "dhProc") ?? "").slice(0, 10);
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(emissao)) return null;

  const toma = filho(dps, "toma");
  const tomaCnpj = texto(toma, "CNPJ");
  const tomadorTipo = tomaCnpj ? "PJ" : texto(toma, "CPF") ? "PF" : texto(toma, "NIF") || texto(toma, "cNaoNIF") ? "EXTERIOR" : null;
  const tribNac = texto(dps, "serv", "cServ", "cTribNac");
  const itemLc116 = tribNac && /^\d{4}/.test(tribNac) ? `${Number(tribNac.slice(0, 2))}.${tribNac.slice(2, 4)}` : null;
  const tpRet = texto(dps, "valores", "trib", "tribMun", "tpRetISSQN");

  const ibs = filho(inf, "IBSCBS");
  const val = filho(ibs, "valores");
  const tot = filho(ibs, "totCIBS");
  const g = filho(dps, "IBSCBS", "valores", "trib", "gIBSCBS");

  return {
    modelo: "NFSE",
    chave: id.replace(/^NFS/, ""),
    numero: texto(inf, "nNFSe"),
    emissao,
    competencia: texto(dps, "dCompet"),
    prestadorDocumento: texto(inf, "emit", "CNPJ") ?? texto(inf, "emit", "CPF") ?? texto(dps, "prest", "CNPJ"),
    tomadorTipo,
    tomadorDocumento: tomaCnpj,
    tomadorNome: tomaCnpj ? texto(toma, "xNome") : null,
    descricao: texto(dps, "serv", "cServ", "xDescServ")?.slice(0, 300) ?? null,
    nbs: texto(dps, "serv", "cServ", "cNBS"),
    itemLc116,
    valorServicoCentavos: centavos(texto(dps, "valores", "vServPrest", "vServ")),
    issCentavos: centavos(texto(inf, "valores", "vISSQN")),
    issRetido: tpRet === "2" || tpRet === "3",
    temGrupoIbsCbs: !!ibs,
    cst: texto(g, "CST"),
    cclasstrib: texto(g, "cClassTrib"),
    baseCentavos: centavos(texto(val, "vBC")),
    cbsCentavos: centavos(texto(tot, "gCBS", "vCBS")),
    ibsUfCentavos: centavos(texto(tot, "gIBS", "gIBSUFTot", "vIBSUF")),
    ibsMunCentavos: centavos(texto(tot, "gIBS", "gIBSMunTot", "vIBSMun")),
    aliquotaCbsBp: bp(texto(val, "fed", "pCBS")),
    aliquotaIbsUfBp: bp(texto(val, "uf", "pIBSUF")),
    aliquotaIbsMunBp: bp(texto(val, "mun", "pIBSMun")),
    reducaoCbsBp: bp(texto(val, "fed", "pRedAliqCBS")),
    reducaoIbsUfBp: bp(texto(val, "uf", "pRedAliqUF")),
    reducaoIbsMunBp: bp(texto(val, "mun", "pRedAliqMun")),
  };
}

// ───────────── Tabelas na data da nota ─────────────

export type TabelasBrutas = {
  nbs: ({ codigo: string; descricao: string } & Vigencia)[];
  classif: ({ nbs: string; itemLc116: string; cclasstrib: string } & Vigencia)[];
  cclasstrib: ({ codigo: string; cst: string } & Vigencia)[];
  reducoes: ({ cclasstrib: string; tributo: string; percentual: number } & Vigencia)[];
  aliquotas: ({ tributo: string; aliquota: number } & Vigencia)[];
};
export type TabelasNota = TabelasConferencia & {
  aliquotaBp: Record<Tributo, number>;
  reducaoPorTributoBp: Record<string, Record<Tributo, number>>;
  cstPorCClass: Record<string, string>;
};

const vigente = (l: Vigencia, data: string) => l.inicio <= data && (!l.fim || data <= l.fim);

/** As tabelas oficiais como valiam na data (cada nota é conferida pela regra do seu dia). */
export function tabelasNaData(b: TabelasBrutas, data: string): TabelasNota {
  const aliquotaBp = { CBS: 0, IBS_UF: 0, IBS_MUN: 0 } as Record<Tributo, number>;
  for (const a of b.aliquotas) if (vigente(a, data) && a.tributo in aliquotaBp) aliquotaBp[a.tributo as Tributo] = Math.round(a.aliquota * 100);
  const reducaoPorTributoBp: Record<string, Record<Tributo, number>> = {};
  for (const r of [...b.reducoes].sort((x, y) => x.inicio.localeCompare(y.inicio)))
    if (vigente(r, data) && TRIBUTOS.includes(r.tributo as Tributo))
      (reducaoPorTributoBp[r.cclasstrib] ??= { CBS: 0, IBS_UF: 0, IBS_MUN: 0 })[r.tributo as Tributo] = Math.round(r.percentual * 100);
  const cstPorCClass: Record<string, string> = {};
  for (const c of [...b.cclasstrib].sort((x, y) => x.inicio.localeCompare(y.inicio))) if (c.inicio <= data) cstPorCClass[c.codigo] = c.cst;
  return {
    nbs: b.nbs,
    classif: b.classif,
    reducaoBp: Object.fromEntries(Object.entries(reducaoPorTributoBp).map(([c, r]) => [c, r.CBS])),
    aliquotaRefBp: aliquotaBp.CBS + aliquotaBp.IBS_UF + aliquotaBp.IBS_MUN,
    aliquotaBp,
    reducaoPorTributoBp,
    cstPorCClass,
  };
}

// ───────────── Conferência da nota ─────────────

export type AchadoNota = Omit<Achado, "regra"> & {
  regra:
    | Achado["regra"]
    | "SEM_GRUPO_IBSCBS"
    | "CST_NAO_COMBINA"
    | "ALIQUOTA_DIVERGENTE"
    | "BASE_MAIOR_QUE_SERVICO"
    | "VALOR_DIVERGENTE"
    | "FICHA_DIVERGENTE"
    | "SEM_FICHA";
};
export type ContextoNota = {
  /** Regime da empresa: no Simples, o grupo IBS/CBS é opcional em 2026. */
  regime: string | null;
  /** cClassTrib das fichas conferidas, por NBS. Null = a empresa ainda não tem ficha nenhuma. */
  fichas: Map<string, Set<string>> | null;
};

const reais = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (b: number) => `${(b / 100).toLocaleString("pt-BR")}%`;

/** Confere uma nota na regra da data dela. Impacto em centavos sobre a base da própria nota. */
export function conferirNota(n: NotaLida, ctx: ContextoNota, t: TabelasNota): AchadoNota[] {
  if (!n.temGrupoIbsCbs) {
    const simples = ctx.regime === "SIMPLES";
    return [
      {
        nivel: simples ? "ALERTA" : "ERRO",
        regra: "SEM_GRUPO_IBSCBS",
        texto: simples
          ? "Nota sem o grupo IBS/CBS. No Simples é opcional em 2026; a partir de 2027 passa a ser exigido."
          : "Nota sem o grupo IBS/CBS (CST, cClassTrib e valores da reforma). Fora do Simples, a nota de 2026 já deve trazer.",
      },
    ];
  }

  const achados: AchadoNota[] = [];
  const cc = n.cclasstrib;
  if (cc && n.cst && t.cstPorCClass[cc] && t.cstPorCClass[cc] !== n.cst)
    achados.push({ nivel: "ALERTA", regra: "CST_NAO_COMBINA", texto: `CST ${n.cst} não é o da classificação ${cc} (esperado ${t.cstPorCClass[cc]}).` });

  const destacada: Record<Tributo, { aliq: number | null; valor: number }> = {
    CBS: { aliq: n.aliquotaCbsBp, valor: n.cbsCentavos },
    IBS_UF: { aliq: n.aliquotaIbsUfBp, valor: n.ibsUfCentavos },
    IBS_MUN: { aliq: n.aliquotaIbsMunBp, valor: n.ibsMunCentavos },
  };
  const aliqErradas = TRIBUTOS.filter((tr) => destacada[tr].aliq != null && destacada[tr].aliq !== t.aliquotaBp[tr]);
  if (aliqErradas.length)
    achados.push({
      nivel: "ALERTA",
      regra: "ALIQUOTA_DIVERGENTE",
      texto: `Alíquota fora da referência da data: ${aliqErradas.map((tr) => `${ROTULO[tr]} ${pct(destacada[tr].aliq!)} (referência ${pct(t.aliquotaBp[tr])})`).join("; ")}.`,
    });

  if (n.valorServicoCentavos > 0 && n.baseCentavos > n.valorServicoCentavos)
    achados.push({
      nivel: "ALERTA",
      regra: "BASE_MAIOR_QUE_SERVICO",
      texto: `Base do IBS/CBS (${reais(n.baseCentavos)}) maior que o valor do serviço (${reais(n.valorServicoCentavos)}).`,
    });

  // Recalcula cada tributo pela tabela da data, com a redução do próprio cClassTrib da nota.
  const red = (cc && t.reducaoPorTributoBp[cc]) || { CBS: 0, IBS_UF: 0, IBS_MUN: 0 };
  const difs = TRIBUTOS.map((tr) => {
    const esperado = Math.round((n.baseCentavos * t.aliquotaBp[tr] * (BP - red[tr])) / BP / BP);
    return { tr, esperado, destacado: destacada[tr].valor, dif: destacada[tr].valor - esperado };
  }).filter((d) => Math.abs(d.dif) > 1);
  if (difs.length)
    achados.push({
      nivel: "ERRO",
      regra: "VALOR_DIVERGENTE",
      impactoCentavos: difs.reduce((s, d) => s + Math.abs(d.dif), 0),
      texto: `Valor destacado diferente do recalculado: ${difs.map((d) => `${ROTULO[d.tr]} ${reais(d.destacado)} (conta dá ${reais(d.esperado)})`).join("; ")}.`,
    });

  // A classificação usada é a certa para a NBS? (pagando a mais / redução indevida)
  achados.push(...conferirServico({ nbs: n.nbs, itemLc116: n.itemLc116, cclasstrib: cc }, n.emissao, t, n.baseCentavos));

  if (ctx.fichas && n.nbs && cc) {
    const daFicha = ctx.fichas.get(n.nbs);
    if (!daFicha) achados.push({ nivel: "ALERTA", regra: "SEM_FICHA", texto: `Nenhum serviço com a NBS ${n.nbs} tem ficha fiscal conferida.` });
    else if (!daFicha.has(cc))
      achados.push({ nivel: "ALERTA", regra: "FICHA_DIVERGENTE", texto: `Nota saiu com ${cc}; a ficha conferida da NBS ${n.nbs} diz ${[...daFicha].join(", ")}.` });
  }
  return achados;
}
