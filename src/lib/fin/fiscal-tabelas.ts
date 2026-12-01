/** Tabelas oficiais da reforma tributária (CBS/IBS) vindas da calculadora da Receita Federal
 * (github.com/ReceitaFederal/calculadora-rtc-regime-regular, licença MIT).
 *
 * A Receita publica a base como scripts SQLite do flyway. O script
 * scripts/fin-fiscal-carga.ts roda esses scripts num SQLite em memória, lê as tabelas brutas
 * e passa por aqui: converter para o nosso formato (fin_fiscal_*) e conferir um gabarito antes
 * de gravar. Ver ARQUITETURA_BPO_FINANCEIRO.md §5.8. */

export type Data = string; // "AAAA-MM-DD"

export interface TabelasRfbBrutas {
  versoes: { VRBD_ID: number; VRBD_DATA: string; VRBD_DESCRICAO: string | null; VRBD_VERSAO_BASE_DADO: string }[];
  tributos: { TBTO_ID: number; TBTO_SIGLA: string }[];
  situacoes: { SITR_ID: number; SITR_CD: string }[];
  nbs: { NBS_CD: string; NBS_DESCRICAO: string; NBS_LC_116: string | null; NBS_INICIO_VIGENCIA: string; NBS_FIM_VIGENCIA: string | null }[];
  classificacoes: {
    CLTR_ID: number;
    CLTR_CD: string;
    CLTR_DESCRICAO: string;
    CLTR_SITR_ID: number;
    CLTR_TIPO_ALIQUOTA: string | null;
    CLTR_NOMENCLATURA: string | null;
    CLTR_INICIO_VIGENCIA: string;
    CLTR_FIM_VIGENCIA: string | null;
  }[];
  reducoes: { PERE_CLTR_ID: number; PERE_TBTO_ID: number; PERE_VALOR: number; PERE_INICIO_VIGENCIA: string; PERE_FIM_VIGENCIA: string | null }[];
  aliquotasRef: { ALRE_TBTO_ID: number; ALRE_VALOR: number; ALRE_INICIO_VIGENCIA: string; ALRE_FIM_VIGENCIA: string | null }[];
  classifNbs: {
    CNIL_NBS_CD: string;
    CNIL_LSLC_CD: string;
    CNIL_CLTR_ID: number;
    CNIL_IOIC_ID: number;
    CNIL_INICIO_VIGENCIA: string;
    CNIL_FIM_VIGENCIA: string | null;
  }[];
}

export type Tributo = "CBS" | "IBS_UF" | "IBS_MUN" | "IS";

export interface TabelasFiscais {
  versao: { versao: number; codigo: string; publicadaEm: Data; descricao: string | null; commitOrigem: string };
  nbs: { codigo: string; descricao: string; itemLc116: string | null; inicio: Data; fim: Data | null }[];
  cclasstrib: { codigo: string; inicio: Data; fim: Data | null; cst: string; descricao: string; tipoAliquota: string | null; nomenclatura: string | null }[];
  reducoes: { cclasstrib: string; cclasstribInicio: Data; tributo: Tributo; percentual: number; inicio: Data; fim: Data | null }[];
  nbsClassificacao: { nbs: string; itemLc116: string; cclasstrib: string; inicio: Data; fim: Data | null }[];
  aliquotasRef: { tributo: Tributo; ente: string; aliquota: number; inicio: Data; fim: Data | null }[];
}

/** Só os scripts versionados (V0002__…), em ordem NUMÉRICA — "V0100" vem depois de "V0099". */
export function ordenarScriptsFlyway(nomes: string[]): string[] {
  const num = (n: string) => Number(/^V(\d+)__/.exec(n)![1]);
  return nomes.filter((n) => /^V\d+__.*\.sql$/i.test(n)).sort((a, b) => num(a) - num(b));
}

/** Os scripts ligam a checagem de chave estrangeira no meio, mas só fecham na ordem completa
 * do flyway (inclusive o afterMigrate). Tiramos o "ON" e conferimos tudo no fim. */
export function prepararSqlFlyway(sql: string): string {
  return sql.replace(/PRAGMA\s+foreign_keys\s*=\s*ON\s*;/gi, "");
}

const SIGLAS: Record<string, Tributo> = { CBS: "CBS", IBSUF: "IBS_UF", IBSMUN: "IBS_MUN", IS: "IS" };
const dia = (s: string | null): Data | null => (s ? s.slice(0, 10) : null);

export function converterTabelasRfb(b: TabelasRfbBrutas, origem: { commit: string }): TabelasFiscais {
  const ultima = [...b.versoes].sort((x, y) => y.VRBD_ID - x.VRBD_ID)[0];
  if (!ultima) throw new Error("Base da Receita sem VERSAO_BASE_DADO.");

  const tributo = new Map<number, Tributo>();
  for (const t of b.tributos) {
    const sigla = SIGLAS[t.TBTO_SIGLA.toUpperCase()];
    if (sigla) tributo.set(t.TBTO_ID, sigla);
  }
  const tributoDe = (id: number): Tributo => {
    const t = tributo.get(id);
    if (!t) throw new Error(`Tributo ${b.tributos.find((x) => x.TBTO_ID === id)?.TBTO_SIGLA ?? id} desconhecido: atualize SIGLAS em fiscal-tabelas.ts.`);
    return t;
  };

  const cst = new Map(b.situacoes.map((s) => [s.SITR_ID, s.SITR_CD]));
  const classif = new Map(b.classificacoes.map((c) => [c.CLTR_ID, c]));
  const classifDe = (id: number) => {
    const c = classif.get(id);
    if (!c) throw new Error(`Classificação tributária id ${id} referenciada mas inexistente.`);
    return c;
  };

  const unico = <T>(linhas: T[], chave: (l: T) => string): T[] => {
    const vistos = new Set<string>();
    return linhas.filter((l) => {
      const k = chave(l);
      if (vistos.has(k)) return false;
      vistos.add(k);
      return true;
    });
  };

  return {
    versao: {
      versao: ultima.VRBD_ID,
      codigo: ultima.VRBD_VERSAO_BASE_DADO,
      publicadaEm: dia(ultima.VRBD_DATA)!,
      descricao: ultima.VRBD_DESCRICAO,
      commitOrigem: origem.commit,
    },
    nbs: b.nbs.map((n) => ({
      codigo: n.NBS_CD,
      descricao: n.NBS_DESCRICAO,
      itemLc116: n.NBS_LC_116 || null,
      inicio: dia(n.NBS_INICIO_VIGENCIA)!,
      fim: dia(n.NBS_FIM_VIGENCIA),
    })),
    cclasstrib: b.classificacoes
      .map((c) => ({
        codigo: c.CLTR_CD,
        inicio: dia(c.CLTR_INICIO_VIGENCIA)!,
        fim: dia(c.CLTR_FIM_VIGENCIA),
        cst: cst.get(c.CLTR_SITR_ID) ?? "",
        descricao: c.CLTR_DESCRICAO,
        tipoAliquota: c.CLTR_TIPO_ALIQUOTA,
        nomenclatura: c.CLTR_NOMENCLATURA,
      }))
      .sort((x, y) => x.codigo.localeCompare(y.codigo) || x.inicio.localeCompare(y.inicio)),
    reducoes: unico(
      b.reducoes.map((r) => {
        const c = classifDe(r.PERE_CLTR_ID);
        return {
          cclasstrib: c.CLTR_CD,
          cclasstribInicio: dia(c.CLTR_INICIO_VIGENCIA)!,
          tributo: tributoDe(r.PERE_TBTO_ID),
          percentual: r.PERE_VALOR,
          inicio: dia(r.PERE_INICIO_VIGENCIA)!,
          fim: dia(r.PERE_FIM_VIGENCIA),
        };
      }),
      (r) => [r.cclasstrib, r.cclasstribInicio, r.tributo, r.inicio].join("|"),
    ),
    // A Receita repete a linha por indicador de operação (IOIC); para a conferência basta uma.
    nbsClassificacao: unico(
      b.classifNbs.map((c) => ({
        nbs: c.CNIL_NBS_CD,
        itemLc116: c.CNIL_LSLC_CD,
        cclasstrib: classifDe(c.CNIL_CLTR_ID).CLTR_CD,
        inicio: dia(c.CNIL_INICIO_VIGENCIA)!,
        fim: dia(c.CNIL_FIM_VIGENCIA),
      })),
      (c) => [c.nbs, c.itemLc116, c.cclasstrib, c.inicio].join("|"),
    ),
    aliquotasRef: b.aliquotasRef.map((a) => ({
      tributo: tributoDe(a.ALRE_TBTO_ID),
      ente: "",
      aliquota: a.ALRE_VALOR,
      inicio: dia(a.ALRE_INICIO_VIGENCIA)!,
      fim: dia(a.ALRE_FIM_VIGENCIA),
    })),
  };
}

/** Gabarito: o que tem de ser verdade numa base boa. Se algo falhar, a carga não grava nada. */
export const GABARITO_SAUDE = { nbsConsulta: "123012100", cclasstrib: "200029", reducao: 60 } as const;

export function conferirTabelas(t: TabelasFiscais): string[] {
  const p: string[] = [];
  const invertida = (inicio: Data, fim: Data | null) => fim !== null && fim < inicio;

  for (const n of t.nbs) if (invertida(n.inicio, n.fim)) p.push(`NBS ${n.codigo}: vigência termina (${n.fim}) antes de começar (${n.inicio}).`);
  for (const c of t.cclasstrib) if (invertida(c.inicio, c.fim)) p.push(`cClassTrib ${c.codigo}: vigência invertida.`);
  for (const r of t.reducoes) {
    if (invertida(r.inicio, r.fim)) p.push(`Redução ${r.cclasstrib}/${r.tributo}: vigência invertida.`);
    if (!(r.percentual >= 0 && r.percentual <= 100)) p.push(`Redução ${r.cclasstrib}/${r.tributo} = ${r.percentual}%: fora de 0–100.`);
  }
  for (const a of t.aliquotasRef) if (!(a.aliquota >= 0 && a.aliquota <= 100)) p.push(`Alíquota de referência ${a.tributo} = ${a.aliquota}%: fora de 0–100.`);

  const chavesCClass = new Set<string>();
  for (const c of t.cclasstrib) {
    const k = `${c.codigo}|${c.inicio}`;
    if (chavesCClass.has(k)) p.push(`cClassTrib ${c.codigo} repetida com o mesmo início ${c.inicio}.`);
    chavesCClass.add(k);
  }

  const nbs = new Set(t.nbs.map((n) => n.codigo));
  const faltando = [...new Set(t.nbsClassificacao.filter((c) => !nbs.has(c.nbs)).map((c) => c.nbs))];
  for (const n of faltando.slice(0, 10)) p.push(`NBS ${n} aparece na classificação mas não existe na tabela de NBS.`);
  if (faltando.length > 10) p.push(`… e mais ${faltando.length - 10} NBS inexistentes.`);

  const g = GABARITO_SAUDE;
  for (const trib of ["CBS", "IBS_UF", "IBS_MUN"] as const) {
    if (!t.reducoes.some((r) => r.cclasstrib === g.cclasstrib && r.tributo === trib && r.percentual === g.reducao))
      p.push(`Saúde (${g.cclasstrib}) sem ${g.reducao}% de redução em ${trib}: a regra mudou ou a base veio errada.`);
  }
  if (!t.nbsClassificacao.some((c) => c.nbs === g.nbsConsulta && c.cclasstrib === g.cclasstrib))
    p.push(`NBS de consulta médica ${g.nbsConsulta} não leva mais a ${g.cclasstrib}.`);

  return p;
}
