/** Conferência fiscal da reforma (CBS/IBS) por serviço e sugestão da ficha fiscal.
 *
 * As tabelas vêm de fin_fiscal_* (dados oficiais da Receita, carregados na F1). A ficha de cada
 * serviço (NBS + item da lista do ISS + cClassTrib) é conferida aqui contra a tabela vigente na
 * data. Pontos-base (BP = 10.000) e centavos. Ver ARQUITETURA_BPO_FINANCEIRO.md §5.8. */

const BP = 10_000;

type Vigencia = { inicio: string; fim: string | null };
export type TabelasConferencia = {
  nbs: ({ codigo: string; descricao: string } & Vigencia)[];
  classif: ({ nbs: string; itemLc116: string; cclasstrib: string } & Vigencia)[];
  /** % de redução (CBS) por cClassTrib, em pontos-base: 200029 → 6000. */
  reducaoBp: Record<string, number>;
  /** CBS + IBS de referência na data, em pontos-base (2026: 90 + 10 = 100). */
  aliquotaRefBp: number;
};

export type Ficha = { nbs: string | null; itemLc116: string | null; cclasstrib: string | null };
export type Achado = {
  nivel: "ERRO" | "RISCO" | "ALERTA";
  regra:
    | "NBS_AUSENTE"
    | "NBS_INVALIDA"
    | "LC116_AUSENTE"
    | "LC116_NAO_COMBINA"
    | "CCLASSTRIB_AUSENTE"
    | "PAGANDO_A_MAIOR"
    | "REDUCAO_INDEVIDA"
    | "CCLASSTRIB_DIVERGENTE";
  texto: string;
  /** Paga a mais (+) ou risco de autuação (+, valor que pode ser cobrado), sobre a base informada. */
  impactoCentavos?: number;
};

const vigente = (l: Vigencia, data: string) => l.inicio <= data && (!l.fim || data <= l.fim);
const pct = (bp: number) => `${(bp / 100).toLocaleString("pt-BR")}%`;

/** Confere a ficha de um serviço na data. `baseCentavos` = faturamento sobre o qual medir o impacto. */
export function conferirServico(ficha: Ficha, data: string, t: TabelasConferencia, baseCentavos = 0): Achado[] {
  const { nbs, itemLc116, cclasstrib } = ficha;
  if (!nbs) return [{ nivel: "ERRO", regra: "NBS_AUSENTE", texto: "Sem código NBS: a nota fiscal da reforma exige." }];
  if (!t.nbs.some((n) => n.codigo === nbs && vigente(n, data)))
    return [{ nivel: "ERRO", regra: "NBS_INVALIDA", texto: `NBS ${nbs} não existe ou não vale em ${data.split("-").reverse().join("/")}.` }];

  const achados: Achado[] = [];
  const opcoes = t.classif.filter((c) => c.nbs === nbs && vigente(c, data));
  const itens = [...new Set(opcoes.map((c) => c.itemLc116))].sort();
  if (!itemLc116) achados.push({ nivel: "ALERTA", regra: "LC116_AUSENTE", texto: `Sem item da lista do ISS. Para esta NBS: ${itens.join(", ") || "—"}.` });
  else if (opcoes.length && !itens.includes(itemLc116))
    achados.push({ nivel: "ALERTA", regra: "LC116_NAO_COMBINA", texto: `Item ${itemLc116} do ISS não combina com a NBS ${nbs} (esperado: ${itens.join(", ")}).` });

  const doItem = itemLc116 && itens.includes(itemLc116) ? opcoes.filter((c) => c.itemLc116 === itemLc116) : opcoes;
  const esperados = [...new Set(doItem.map((c) => c.cclasstrib))];
  if (!esperados.length) return achados;
  if (!cclasstrib) {
    achados.push({ nivel: "ERRO", regra: "CCLASSTRIB_AUSENTE", texto: `Sem classificação tributária. Para esta NBS: ${esperados.join(", ")}.` });
    return achados;
  }
  if (esperados.includes(cclasstrib)) return achados;

  const red = (c: string) => t.reducaoBp[c] ?? 0;
  const melhor = esperados.reduce((a, b) => (red(b) > red(a) ? b : a));
  const dif = red(melhor) - red(cclasstrib);
  const impacto = Math.round((baseCentavos * t.aliquotaRefBp * Math.abs(dif)) / BP / BP);
  if (dif > 0)
    achados.push({
      nivel: "ERRO",
      regra: "PAGANDO_A_MAIOR",
      impactoCentavos: impacto,
      texto: `Classificação ${cclasstrib} perde ${pct(dif)} de redução que a NBS ${nbs} permite (${melhor}): imposto pago a mais.`,
    });
  else if (dif < 0)
    achados.push({
      nivel: "RISCO",
      regra: "REDUCAO_INDEVIDA",
      impactoCentavos: impacto,
      texto: `Classificação ${cclasstrib} dá ${pct(-dif)} a mais de redução do que a NBS ${nbs} permite (${esperados.join(", ")}): risco de autuação.`,
    });
  else
    achados.push({ nivel: "ALERTA", regra: "CCLASSTRIB_DIVERGENTE", texto: `Classificação ${cclasstrib} não é a prevista para a NBS ${nbs} (${esperados.join(", ")}).` });
  return achados;
}

// ───────────── Sugestão da ficha pelo nome e pelo código TUSS ─────────────

type Regra = { nbs: string; rotulo: string; palavras: RegExp; tuss?: RegExp; itemPreferido?: string[] };

/** Ordem importa: a mais específica primeiro ("Consulta - Nutrição" é nutrição; "Consulta -
 * Cirurgia Geral" é consulta). O nome é lido antes do TUSS: o TUSS só decide quando o nome não diz. */
const REGRAS: Regra[] = [
  { nbs: "123012300", rotulo: "odontologia", palavras: /odonto|dentar|dentist|ortodont|endodont|canal dent/ },
  { nbs: "123019800", rotulo: "psicologia", palavras: /psicolog|psicoterap/ },
  { nbs: "123019900", rotulo: "nutrição", palavras: /nutri(c|ç)|nutricion/, itemPreferido: ["4.10"] },
  { nbs: "123019200", rotulo: "fisioterapia", palavras: /fisioterap|pilates clin|rpg\b/ },
  { nbs: "123019100", rotulo: "enfermagem", palavras: /enfermag|curativo|vacina|aplica(c|ç)ao de inje|inje(c|ç)ao/ },
  {
    nbs: "123019300",
    rotulo: "laboratório",
    palavras: /hemograma|laborat|\bpcr\b|glicemia|colesterol|urina|sorolog|cultura|genotip|\btsh\b|exame de sangue|hormon/,
    tuss: /^40[34]/,
    itemPreferido: ["4.02", "4.03"],
  },
  {
    nbs: "123019400",
    rotulo: "diagnóstico por imagem",
    palavras: /ultrass|ultra-?som|\busg?\b|ecografia|doppler|raio|\brx\b|radiograf|tomograf|ressonan|mamograf|densitometr/,
    tuss: /^4(08|09|10|11)/,
    itemPreferido: ["4.02"],
  },
  { nbs: "123012100", rotulo: "consulta / clínica médica", palavras: /consulta|check-?up|avalia(c|ç)ao|retorno|bioimped/, tuss: /^101/, itemPreferido: ["4.03"] },
  {
    nbs: "123012200",
    rotulo: "procedimento médico especializado",
    palavras:
      /endoscop|colonoscop|cistoscop|uretroscop|peniscop|colposcop|biops|mielograma|cirurg|ectomia|plastia|exerese|cauteriz|eletrocoag|\bdiu\b|implan|cateteris|dilata(c|ç)ao|infiltra|eletrocardio|\becg\b|urodinam|urofluxo|duplo j/,
    tuss: /^(3|4)/,
  },
];

const normalizar = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

export type Sugestao = { nbs: string; itemLc116: string; cclasstrib: string; motivo: string };

/** Sugere NBS, item do ISS e cClassTrib para um serviço. Só sugere: quem confere é o analista
 * (ou a gestão). Devolve null quando não reconhece — melhor vazio que errado. */
export function sugerirFicha({ nome, tuss }: { nome: string; tuss: string | null }, data: string, t: TabelasConferencia): Sugestao | null {
  const texto = normalizar(nome);
  const codigo = (tuss ?? "").replace(/\D/g, "");
  const candidatas = [...REGRAS.filter((r) => r.palavras.test(texto)), ...REGRAS.filter((r) => r.tuss && codigo && r.tuss.test(codigo))];
  for (const r of candidatas) {
    const porTuss = !!(r.tuss && codigo && r.tuss.test(codigo));
    const porPalavra = r.palavras.test(texto);

    const opcoes = t.classif.filter((c) => c.nbs === r.nbs && vigente(c, data));
    if (!opcoes.length || !t.nbs.some((n) => n.codigo === r.nbs && vigente(n, data))) continue;
    const itens = [...new Set(opcoes.map((c) => c.itemLc116))].sort();
    const item = (r.itemPreferido ?? ["4.03"]).find((i) => itens.includes(i)) ?? itens[0];
    const red = (c: string) => t.reducaoBp[c] ?? 0;
    const cclasstrib = opcoes.filter((c) => c.itemLc116 === item).map((c) => c.cclasstrib).reduce((a, b) => (red(b) > red(a) ? b : a));
    const motivo = porPalavra && !porTuss ? `nome parece ${r.rotulo}` : `TUSS ${codigo} (${r.rotulo})`;
    return { nbs: r.nbs, itemLc116: item, cclasstrib, motivo };
  }
  return null;
}
