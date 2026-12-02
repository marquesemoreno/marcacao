/** Plano de contas padrão para clínicas, modelo Sinergia (docs/PLANO_MODULO_FINANCEIRO.md §4.5).
 * É copiado para cada entidade nova (e lá pode ser editado). Gravado no banco por
 * scripts/fin-seed-plano-padrao.ts. Em conta de grupo (sintética) o grupo da DRE é só
 * indicativo: a DRE soma pelas folhas. */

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

export type ChartAccount = {
  codigo: string;
  nome: string;
  grupoDre: DreGroup;
  aceitaLancamento: boolean;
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

const group = (codigo: string, nome: string, grupoDre: DreGroup): ChartAccount => ({
  codigo,
  nome,
  grupoDre,
  aceitaLancamento: false,
});
const leaf = (codigo: string, nome: string, grupoDre: DreGroup): ChartAccount => ({
  codigo,
  nome,
  grupoDre,
  aceitaLancamento: true,
});

export const DEFAULT_CHART: ChartAccount[] = [
  group("1", "Receita bruta", "RECEITA_BRUTA"),
  leaf("1.1", "Consultas particulares", "RECEITA_BRUTA"),
  leaf("1.2", "Consultas convênio", "RECEITA_BRUTA"),
  leaf("1.3", "Exames", "RECEITA_BRUTA"),
  leaf("1.4", "Procedimentos e cirurgias", "RECEITA_BRUTA"),
  leaf("1.5", "Outras receitas operacionais", "RECEITA_BRUTA"),

  group("2", "Deduções da receita", "DEDUCAO"),
  leaf("2.1", "Impostos sobre a receita (DAS, ISS, PIS, COFINS)", "DEDUCAO"),
  leaf("2.2", "Glosas de convênio", "DEDUCAO"),
  leaf("2.3", "Cancelamentos e devoluções", "DEDUCAO"),

  group("3", "Custos diretos", "CUSTO_DIRETO"),
  leaf("3.1", "Repasse médico e de profissionais", "CUSTO_DIRETO"),
  leaf("3.2", "Materiais e medicamentos", "CUSTO_DIRETO"),
  leaf("3.3", "Taxas de cartão (MDR)", "CUSTO_DIRETO"),
  leaf("3.4", "Laboratório e serviços terceirizados", "CUSTO_DIRETO"),

  group("4", "Despesas operacionais", "DESPESA_ADMIN"),
  leaf("4.1", "Pessoal (salários, encargos, benefícios, pró-labore)", "DESPESA_PESSOAL"),
  leaf("4.2", "Ocupação (aluguel, condomínio, energia, água, manutenção)", "DESPESA_OCUPACAO"),
  leaf("4.3", "Administrativas (contador, sistemas, telefonia, escritório)", "DESPESA_ADMIN"),
  leaf("4.4", "Marketing (anúncios, agência, site)", "DESPESA_MARKETING"),

  leaf("5", "Resultado financeiro (juros, tarifas, antecipação, rendimentos)", "RESULTADO_FINANCEIRO"),
  leaf("6", "IR e CSLL", "IMPOSTO_LUCRO"),

  group("7", "Não operacional", "NAO_OPERACIONAL"),
  leaf("7.1", "Investimentos (equipamentos)", "NAO_OPERACIONAL"),
  leaf("7.2", "Empréstimos (entrada e amortização)", "NAO_OPERACIONAL"),
  leaf("7.3", "Distribuição de lucros", "NAO_OPERACIONAL"),
  leaf("7.4", "Aportes dos sócios", "NAO_OPERACIONAL"),

  leaf("8", "Transferências entre contas", "TRANSFERENCIA"),
];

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
  }
  const parents = new Set(chart.map((c) => parentCode(c.codigo)).filter((p): p is string => p !== null));
  for (const codigo of parents) {
    const conta = chart.find((c) => c.codigo === codigo);
    if (conta?.aceitaLancamento) problems.push(`${codigo}: tem contas filhas, então não pode receber lançamento`);
  }
  return problems;
}
