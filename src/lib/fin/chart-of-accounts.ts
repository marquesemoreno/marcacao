/** Plano de contas padrão de saúde, modelo Sinergia (docs/PLANO_MODULO_FINANCEIRO.md §4.5),
 * ampliado em 03/12/2026 para 3 níveis a partir das referências (planilha Smart, Nibo).
 * É copiado para cada entidade nova (e lá pode ser editado). Gravado no banco por
 * scripts/fin-seed-plano-padrao.ts. Em conta de grupo (sintética) o grupo da DRE é só
 * indicativo: a DRE soma pelas folhas.
 *
 * Códigos são estáveis: o banco (FinMapeamentoConta, rateios) guarda o código ou a linha da
 * conta. Conta nunca muda de código; folha que vira grupo entra em CONTAS_DESDOBRADAS. */

export const DRE_GROUPS = [
  "RECEITA_BRUTA",
  "DEDUCAO",
  "CUSTO_DIRETO",
  "DESPESA_PESSOAL",
  "DESPESA_OCUPACAO",
  "DESPESA_ADMIN",
  "DESPESA_MARKETING",
  "RESULTADO_FINANCEIRO",
  "IMPOSTO_LUCRO",
  "NAO_OPERACIONAL",
  "TRANSFERENCIA",
] as const;
export type DreGroup = (typeof DRE_GROUPS)[number];

/** Como a conta entra no resultado de caixa e no fluxo por atividade. Separa o que o grupo da
 * DRE junta: em "não operacional", investimento × financiamento. */
export const TIPOS_FLUXO = ["RECEITA", "VARIAVEL", "FIXO", "FINANCEIRO", "TRIBUTO_LUCRO", "INVESTIMENTO", "FINANCIAMENTO", "MOVIMENTACAO"] as const;
export type TipoFluxo = (typeof TIPOS_FLUXO)[number];

export type ChartAccount = {
  codigo: string;
  nome: string;
  grupoDre: DreGroup;
  aceitaLancamento: boolean;
  /** Só nas folhas; em conta de grupo é null. */
  tipoFluxo: TipoFluxo | null;
  /** Minúsculas e sem acento (normalizarTexto). Acham a conta e sugerem a classificação. */
  palavrasChave: string[];
  /** Só no plano da empresa (banco): desativada continua na DRE, mas não é sugerida. */
  ativo?: boolean;
  /** Sugestão para a lista de contas obrigatórias (quem marca de fato é FinContaObrigatoria). */
  obrigatoria?: boolean;
};

/** Conta que pode receber uma saída de dinheiro do banco (despesa lançada pelo extrato):
 * tudo menos receita e transferência entre contas. */
export function serveParaSaida(grupo: DreGroup): boolean {
  return grupo !== "RECEITA_BRUTA" && grupo !== "TRANSFERENCIA";
}

/** Não operacional entra no fluxo de caixa (DFC), não na DRE; transferência não entra em nenhum. */
export function isInDre(grupo: DreGroup): boolean {
  return grupo !== "NAO_OPERACIONAL" && grupo !== "TRANSFERENCIA";
}

export function parentCode(codigo: string): string | null {
  const cut = codigo.lastIndexOf(".");
  return cut === -1 ? null : codigo.slice(0, cut);
}

/** Minúsculas, sem acento, só letras/números separados por um espaço. */
export function normalizarTexto(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const FLUXO_DO_GRUPO: Record<DreGroup, TipoFluxo | null> = {
  RECEITA_BRUTA: "RECEITA",
  DEDUCAO: "VARIAVEL",
  CUSTO_DIRETO: "VARIAVEL",
  DESPESA_PESSOAL: "FIXO",
  DESPESA_OCUPACAO: "FIXO",
  DESPESA_ADMIN: "FIXO",
  DESPESA_MARKETING: "FIXO",
  RESULTADO_FINANCEIRO: "FINANCEIRO",
  IMPOSTO_LUCRO: "TRIBUTO_LUCRO",
  // Não operacional não tem padrão: cada folha diz se é investimento ou financiamento.
  NAO_OPERACIONAL: null,
  TRANSFERENCIA: "MOVIMENTACAO",
};

/** Tipo de fluxo de uma conta nova no grupo; null em não operacional (a pessoa escolhe). */
export function fluxoPadrao(grupo: DreGroup): TipoFluxo | null {
  return FLUXO_DO_GRUPO[grupo] ?? null;
}

export const ROTULO_FLUXO: Record<TipoFluxo, string> = {
  RECEITA: "Receita",
  VARIAVEL: "Custo variável",
  FIXO: "Custo fixo",
  FINANCEIRO: "Financeiro",
  TRIBUTO_LUCRO: "IR e CSLL",
  INVESTIMENTO: "Investimento",
  FINANCIAMENTO: "Financiamento",
  MOVIMENTACAO: "Transferência",
};

const group = (codigo: string, nome: string, grupoDre: DreGroup): ChartAccount => ({
  codigo,
  nome,
  grupoDre,
  aceitaLancamento: false,
  tipoFluxo: null,
  palavrasChave: [],
});
const leaf = (
  codigo: string,
  nome: string,
  grupoDre: DreGroup,
  palavrasChave: string[] = [],
  extra: { fluxo?: TipoFluxo; obrigatoria?: true } = {},
): ChartAccount => ({
  codigo,
  nome,
  grupoDre,
  aceitaLancamento: true,
  tipoFluxo: extra.fluxo ?? FLUXO_DO_GRUPO[grupoDre],
  palavrasChave,
  ...(extra.obrigatoria ? { obrigatoria: true } : {}),
});
const obrigatoria = { obrigatoria: true } as const;

export const DEFAULT_CHART: ChartAccount[] = [
  group("1", "Receita bruta", "RECEITA_BRUTA"),
  leaf("1.1", "Consultas particulares", "RECEITA_BRUTA", ["particular"]),
  leaf("1.2", "Consultas convênio", "RECEITA_BRUTA", ["convenio", "plano de saude"]),
  leaf("1.3", "Exames", "RECEITA_BRUTA", ["exame", "imagem"]),
  leaf("1.4", "Procedimentos e cirurgias", "RECEITA_BRUTA", ["procedimento", "cirurgia", "internacao"]),
  leaf("1.5", "Outras receitas operacionais", "RECEITA_BRUTA"),
  leaf("1.6", "Pacotes e planos de tratamento", "RECEITA_BRUTA", ["pacote", "mensalidade"]),
  leaf("1.7", "Venda de produtos", "RECEITA_BRUTA", ["venda de produto"]),

  group("2", "Deduções da receita", "DEDUCAO"),
  leaf("2.1", "Impostos sobre a receita (DAS, ISS, PIS, COFINS)", "DEDUCAO", ["das", "simples nacional", "iss", "pis", "cofins"], obrigatoria),
  leaf("2.2", "Glosas de convênio", "DEDUCAO", ["glosa"]),
  leaf("2.3", "Cancelamentos e devoluções", "DEDUCAO", ["cancelamento", "devolucao", "estorno"]),

  group("3", "Custos diretos", "CUSTO_DIRETO"),
  leaf("3.1", "Repasse médico e de profissionais", "CUSTO_DIRETO", ["repasse", "honorarios medicos"]),
  group("3.2", "Materiais e medicamentos", "CUSTO_DIRETO"),
  leaf("3.2.01", "Materiais médicos e descartáveis", "CUSTO_DIRETO", ["material medico", "descartavel", "insumo"]),
  leaf("3.2.02", "Medicamentos", "CUSTO_DIRETO", ["medicamento"]),
  leaf("3.2.03", "OPME", "CUSTO_DIRETO", ["opme", "protese", "ortese"]),
  leaf("3.2.04", "Gases medicinais", "CUSTO_DIRETO", ["gases medicinais", "oxigenio"]),
  leaf("3.2.05", "Outros materiais e medicamentos", "CUSTO_DIRETO"),
  leaf("3.3", "Taxas de cartão (MDR)", "CUSTO_DIRETO", ["taxa de cartao", "mdr", "adquirente", "maquininha"]),
  leaf("3.4", "Laboratório e serviços terceirizados", "CUSTO_DIRETO", ["laboratorio", "terceirizado"]),
  leaf("3.5", "Esterilização e lavanderia", "CUSTO_DIRETO", ["esterilizacao", "lavanderia"]),
  leaf("3.6", "Comissões sobre vendas", "CUSTO_DIRETO", ["comissao"]),

  group("4", "Despesas operacionais", "DESPESA_ADMIN"),
  group("4.1", "Pessoal", "DESPESA_PESSOAL"),
  leaf("4.1.01", "Salários", "DESPESA_PESSOAL", ["salario", "folha de pagamento"], obrigatoria),
  leaf("4.1.02", "Encargos (INSS, FGTS)", "DESPESA_PESSOAL", ["inss", "fgts", "encargo"], obrigatoria),
  leaf("4.1.03", "Benefícios (vale-transporte, alimentação, plano de saúde)", "DESPESA_PESSOAL", ["vale transporte", "vale refeicao", "vale alimentacao", "beneficio"]),
  leaf("4.1.04", "Férias e 13º salário", "DESPESA_PESSOAL", ["ferias", "13o", "decimo terceiro"]),
  leaf("4.1.05", "Rescisões", "DESPESA_PESSOAL", ["rescisao"]),
  leaf("4.1.06", "Pró-labore dos sócios", "DESPESA_PESSOAL", ["pro labore"], obrigatoria),
  leaf("4.1.07", "Treinamento e uniformes", "DESPESA_PESSOAL", ["treinamento", "curso", "uniforme"]),
  leaf("4.1.08", "Saúde ocupacional (PCMSO, exames admissionais)", "DESPESA_PESSOAL", ["pcmso", "medicina do trabalho"]),
  leaf("4.1.09", "Outras despesas com pessoal", "DESPESA_PESSOAL"),
  group("4.2", "Ocupação", "DESPESA_OCUPACAO"),
  leaf("4.2.01", "Aluguel", "DESPESA_OCUPACAO", ["aluguel"], obrigatoria),
  leaf("4.2.02", "Condomínio", "DESPESA_OCUPACAO", ["condominio"]),
  leaf("4.2.03", "IPTU e taxas do imóvel", "DESPESA_OCUPACAO", ["iptu"]),
  leaf("4.2.04", "Energia elétrica", "DESPESA_OCUPACAO", ["energia", "luz"], obrigatoria),
  leaf("4.2.05", "Água e esgoto", "DESPESA_OCUPACAO", ["agua", "esgoto"], obrigatoria),
  leaf("4.2.06", "Manutenção e conservação", "DESPESA_OCUPACAO", ["manutencao", "conserto", "reparo"]),
  leaf("4.2.07", "Limpeza e higienização", "DESPESA_OCUPACAO", ["limpeza", "higienizacao"]),
  leaf("4.2.08", "Segurança e monitoramento", "DESPESA_OCUPACAO", ["seguranca", "monitoramento", "alarme"]),
  leaf("4.2.09", "Outras despesas de ocupação", "DESPESA_OCUPACAO"),
  group("4.3", "Administrativas", "DESPESA_ADMIN"),
  leaf("4.3.01", "Contabilidade", "DESPESA_ADMIN", ["contabilidade", "contador", "honorarios contabeis"], obrigatoria),
  leaf("4.3.02", "Jurídico e consultorias", "DESPESA_ADMIN", ["advogado", "juridico", "consultoria"]),
  leaf("4.3.03", "Sistemas e software", "DESPESA_ADMIN", ["sistema", "software", "licenca"], obrigatoria),
  leaf("4.3.04", "Telefonia e internet", "DESPESA_ADMIN", ["telefone", "internet", "celular"], obrigatoria),
  leaf("4.3.05", "Material de escritório", "DESPESA_ADMIN", ["material de escritorio", "papelaria"]),
  leaf("4.3.06", "Correios e cartório", "DESPESA_ADMIN", ["correio", "cartorio"]),
  leaf("4.3.07", "Taxas, alvarás e conselhos de classe", "DESPESA_ADMIN", ["alvara", "vigilancia sanitaria", "anuidade"]),
  leaf("4.3.08", "Seguros", "DESPESA_ADMIN", ["seguro"]),
  leaf("4.3.09", "Viagens e deslocamentos", "DESPESA_ADMIN", ["viagem", "combustivel", "estacionamento"]),
  leaf("4.3.10", "Outras despesas administrativas", "DESPESA_ADMIN"),
  group("4.4", "Marketing", "DESPESA_MARKETING"),
  leaf("4.4.01", "Anúncios online", "DESPESA_MARKETING", ["anuncio", "publicidade", "google ads", "meta ads"]),
  leaf("4.4.02", "Agência e produção de conteúdo", "DESPESA_MARKETING", ["agencia", "producao de conteudo"]),
  leaf("4.4.03", "Site e ferramentas de marketing", "DESPESA_MARKETING", ["site", "dominio", "hospedagem"]),
  leaf("4.4.04", "Brindes, eventos e patrocínios", "DESPESA_MARKETING", ["brinde", "evento", "patrocinio"]),
  leaf("4.4.05", "Outras despesas de marketing", "DESPESA_MARKETING"),

  group("5", "Resultado financeiro", "RESULTADO_FINANCEIRO"),
  leaf("5.1", "Juros e multas pagos", "RESULTADO_FINANCEIRO", ["juros", "multa"]),
  leaf("5.2", "Tarifas bancárias", "RESULTADO_FINANCEIRO", ["tarifa"]),
  leaf("5.3", "Antecipação de recebíveis", "RESULTADO_FINANCEIRO", ["antecipacao"]),
  leaf("5.4", "IOF", "RESULTADO_FINANCEIRO", ["iof"]),
  leaf("5.5", "Rendimentos de aplicações", "RESULTADO_FINANCEIRO", ["rendimento", "aplicacao"]),
  leaf("5.6", "Outros resultados financeiros", "RESULTADO_FINANCEIRO"),

  leaf("6", "IR e CSLL", "IMPOSTO_LUCRO", ["irpj", "csll", "imposto de renda"]),

  group("7", "Não operacional", "NAO_OPERACIONAL"),
  leaf("7.1", "Investimentos (equipamentos)", "NAO_OPERACIONAL", ["equipamento", "investimento", "imobilizado"], { fluxo: "INVESTIMENTO" }),
  leaf("7.2", "Empréstimos (entrada e amortização)", "NAO_OPERACIONAL", ["emprestimo", "financiamento"], { fluxo: "FINANCIAMENTO" }),
  leaf("7.3", "Distribuição de lucros", "NAO_OPERACIONAL", ["distribuicao de lucros", "dividendo"], { fluxo: "FINANCIAMENTO" }),
  leaf("7.4", "Aportes dos sócios", "NAO_OPERACIONAL", ["aporte"], { fluxo: "FINANCIAMENTO" }),
  leaf("7.5", "Despesas pessoais dos sócios pagas pela empresa", "NAO_OPERACIONAL", ["despesa pessoal"], { fluxo: "FINANCIAMENTO" }),

  leaf("8", "Transferências entre contas", "TRANSFERENCIA", ["transferencia"]),
];

/** Folhas do plano anterior (até 03/12/2026) que viraram grupo → a folha "outras" que recebe
 * o que já estava nelas (rateios, classificação do ERP, regras, obrigatórias). Mesmo grupo da
 * DRE, então nenhum total muda. Usado pelo script do plano padrão. */
export const CONTAS_DESDOBRADAS: Record<string, string> = {
  "3.2": "3.2.05",
  "4.1": "4.1.09",
  "4.2": "4.2.09",
  "4.3": "4.3.10",
  "4.4": "4.4.05",
  "5": "5.6",
};

/** Lista os problemas do plano (vazio = consistente). */
export function validateChart(chart: ChartAccount[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  const codes = new Set(chart.map((c) => c.codigo));
  for (const conta of chart) {
    if (seen.has(conta.codigo)) problems.push(`${conta.codigo}: código repetido`);
    seen.add(conta.codigo);
    const pai = parentCode(conta.codigo);
    if (pai && !codes.has(pai)) problems.push(`${conta.codigo}: conta pai ${pai} não existe`);
    if (!(DRE_GROUPS as readonly string[]).includes(conta.grupoDre)) problems.push(`${conta.codigo}: grupo ${conta.grupoDre} inválido`);
    if (conta.aceitaLancamento && conta.tipoFluxo === null) problems.push(`${conta.codigo}: folha sem tipo de fluxo`);
    if (conta.tipoFluxo !== null && !(TIPOS_FLUXO as readonly string[]).includes(conta.tipoFluxo)) problems.push(`${conta.codigo}: tipo de fluxo ${conta.tipoFluxo} inválido`);
    if (conta.codigo.split(".").length > 3) problems.push(`${conta.codigo}: mais de 3 níveis`);
    for (const p of conta.palavrasChave)
      if (p !== normalizarTexto(p)) problems.push(`${conta.codigo}: palavra-chave "${p}" deve ser minúscula e sem acento`);
  }
  const parents = new Set(chart.map((c) => parentCode(c.codigo)).filter((p): p is string => p !== null));
  for (const codigo of parents) {
    const conta = chart.find((c) => c.codigo === codigo);
    if (conta?.aceitaLancamento) problems.push(`${codigo}: tem contas filhas, então não pode receber lançamento`);
  }
  return problems;
}
