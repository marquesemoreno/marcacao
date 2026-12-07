/** Cadastros do financeiro (B1): documentos, centros de custo em árvore, contas bancárias e os
 * papéis do sistema no plano de contas. Regras puras: o banco repete as travas principais em
 * trigger/CHECK (migration 20261201180000_fin_cadastros). Ver ARQUITETURA_BPO_FINANCEIRO.md §4.9 e §6.1. */
import { isValidCpf } from "@/lib/cpf";

// ───────────── Documentos ─────────────

/** CNPJ numérico ou alfanumérico (Receita, a partir de jul/2026): 12 posições [0-9A-Z] + 2 dígitos;
 * cada caractere vale o código ASCII − 48 no módulo 11. */
export function validarCnpj(entrada: string): boolean {
  const s = entrada.toUpperCase().replace(/[.\-/\s]/g, "");
  if (!/^[0-9A-Z]{12}\d{2}$/.test(s) || /^(\d)\1{13}$/.test(s)) return false;
  const dv = (base: string) => {
    let peso = 2;
    let soma = 0;
    for (let i = base.length - 1; i >= 0; i--) {
      soma += (base.charCodeAt(i) - 48) * peso;
      peso = peso === 9 ? 2 : peso + 1;
    }
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = dv(s.slice(0, 12));
  const d2 = dv(s.slice(0, 12) + d1);
  return s.endsWith(`${d1}${d2}`);
}

/** CPF ou CNPJ normalizado, ou null se não for válido. */
export function lerDocumento(entrada: string): { tipo: "CPF" | "CNPJ"; valor: string } | null {
  const s = entrada.toUpperCase().replace(/[.\-/\s]/g, "");
  if (/^\d{11}$/.test(s)) return isValidCpf(s) ? { tipo: "CPF", valor: s } : null;
  if (s.length === 14) return validarCnpj(s) ? { tipo: "CNPJ", valor: s } : null;
  return null;
}

// ───────────── Centros de custo ─────────────

export const TIPOS_CENTRO = ["EMPRESA", "FILIAL", "SETOR", "UNIDADE", "ESPECIALIDADE", "PROFISSIONAL", "SALA", "PROJETO", "ADMINISTRATIVO"] as const;
export type TipoCentro = (typeof TIPOS_CENTRO)[number];
export const ROTULO_TIPO_CENTRO: Record<TipoCentro, string> = {
  EMPRESA: "Empresa",
  FILIAL: "Filial",
  SETOR: "Setor",
  UNIDADE: "Unidade",
  ESPECIALIDADE: "Especialidade",
  PROFISSIONAL: "Profissional",
  SALA: "Sala",
  PROJETO: "Projeto",
  ADMINISTRATIVO: "Administrativo",
};

export type Centro = { id: string; entidadeId: string; paiId: string | null; nome: string; tipo: TipoCentro; ativo: boolean };
export type NoCentro = Centro & { nivel: number; caminho: string };

const chave = (s: string) => s.trim().toLocaleLowerCase("pt-BR");

/** A árvore em ordem de leitura (pai antes dos filhos, irmãos por nome). */
export function arvoreCentros(centros: Centro[]): NoCentro[] {
  const filhos = new Map<string | null, Centro[]>();
  const ids = new Set(centros.map((c) => c.id));
  for (const c of centros) {
    const pai = c.paiId && ids.has(c.paiId) ? c.paiId : null;
    filhos.set(pai, [...(filhos.get(pai) ?? []), c]);
  }
  const saida: NoCentro[] = [];
  const visitados = new Set<string>();
  const descer = (pai: string | null, nivel: number, caminho: string[]) => {
    for (const c of (filhos.get(pai) ?? []).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))) {
      if (visitados.has(c.id)) continue;
      visitados.add(c.id);
      const cam = [...caminho, c.nome];
      saida.push({ ...c, nivel, caminho: cam.join(" › ") });
      descer(c.id, nivel + 1, cam);
    }
  };
  descer(null, 0, []);
  return saida;
}

/** Erro ao gravar um centro (novo ou editado), ou null. */
export function erroCentro(
  novo: { id?: string; entidadeId: string; paiId: string | null; nome: string; tipo: TipoCentro },
  existentes: Centro[],
): string | null {
  if (!novo.nome.trim()) return "Informe o nome do centro de custo.";
  if (novo.nome.trim().length > 120) return "Nome com no máximo 120 caracteres.";
  if (!(TIPOS_CENTRO as readonly string[]).includes(novo.tipo)) return "Tipo de centro de custo inválido.";
  if (novo.paiId) {
    if (novo.paiId === novo.id) return "Um centro de custo não pode ficar dentro dele mesmo.";
    const porId = new Map(existentes.map((c) => [c.id, c]));
    const pai = porId.get(novo.paiId);
    if (!pai) return "Centro pai não encontrado.";
    if (pai.entidadeId !== novo.entidadeId) return "O centro pai é de outra empresa.";
    for (let p: Centro | undefined = pai, guarda = 0; p && guarda < 1000; p = p.paiId ? porId.get(p.paiId) : undefined, guarda++)
      if (novo.id && p.id === novo.id) return "Um centro de custo não pode ficar dentro dele mesmo.";
  }
  const repetido = existentes.some(
    (c) => c.id !== novo.id && c.entidadeId === novo.entidadeId && (c.paiId ?? null) === (novo.paiId ?? null) && chave(c.nome) === chave(novo.nome),
  );
  if (repetido) return `Já existe "${novo.nome.trim()}" neste nível.`;
  return null;
}

/** Total de cada centro somando os descendentes: a DRE da filial é a soma dos setores dela
 * (mais o que foi lançado na própria filial). Valores em centavos por centro. */
export function somarArvore(centros: Centro[], valores: Record<string, number>): Record<string, number> {
  const total: Record<string, number> = {};
  const porId = new Map(centros.map((c) => [c.id, c]));
  for (const c of centros) {
    const v = valores[c.id] ?? 0;
    const vistos = new Set<string>();
    for (let p: Centro | undefined = c; p && !vistos.has(p.id); p = p.paiId ? porId.get(p.paiId) : undefined) {
      vistos.add(p.id);
      total[p.id] = (total[p.id] ?? 0) + v;
    }
  }
  return total;
}

// ───────────── Contas bancárias ─────────────

export const TIPOS_CONTA = ["CORRENTE", "POUPANCA", "CAIXA_FISICO", "ADQUIRENTE", "APLICACAO", "CARTAO_CREDITO"] as const;
export type TipoConta = (typeof TIPOS_CONTA)[number];
export const ROTULO_TIPO_CONTA: Record<TipoConta, string> = {
  CORRENTE: "Conta corrente",
  POUPANCA: "Poupança",
  CAIXA_FISICO: "Caixa físico",
  ADQUIRENTE: "Maquininha / adquirente",
  APLICACAO: "Aplicação",
  CARTAO_CREDITO: "Cartão de crédito",
};
const PRECISA_BANCO: TipoConta[] = ["CORRENTE", "POUPANCA", "APLICACAO"];

export type ContaInput = {
  tipo: string;
  apelido: string;
  bancoCodigo: string | null;
  agencia: string | null;
  conta: string | null;
  saldoInicialCentavos: number;
  saldoInicialData: string;
};

export function erroContaBancaria(c: ContaInput): string | null {
  if (!(TIPOS_CONTA as readonly string[]).includes(c.tipo)) return "Tipo de conta inválido.";
  if (!c.apelido?.trim()) return "Informe o apelido da conta (como a equipe a chama).";
  if (c.apelido.trim().length > 80) return "Apelido com no máximo 80 caracteres.";
  if (c.bancoCodigo && !/^\d{3}$/.test(c.bancoCodigo)) return "Código do banco com 3 dígitos (ex.: 341, 001, 260).";
  if (PRECISA_BANCO.includes(c.tipo as TipoConta) && !c.bancoCodigo) return "Informe o código do banco.";
  if (c.agencia && !/^[\d-]{1,10}$/.test(c.agencia)) return "Agência só com números.";
  if (c.conta && !/^[\dXx-]{1,20}$/.test(c.conta)) return "Conta só com números, traço e dígito.";
  if (!Number.isSafeInteger(c.saldoInicialCentavos)) return "Saldo inicial inválido.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.saldoInicialData ?? "")) return "Data do saldo inicial inválida.";
  return null;
}

export const TAXA_MAX_CHEQUE_ESPECIAL_BP = 800; // 8% ao mês: teto do Banco Central (Res. CMN 4.765/2019)

export type ExtrasContaInput = { limiteCentavos: number | null; taxaBp: number | null; fechamentoDia: number | null; vencimentoDia: number | null; contaPagamentoId: string | null };
export type ExtrasConta = {
  chequeEspecialLimiteCentavos: number | null;
  chequeEspecialTaxaBp: number | null;
  cartaoFechamentoDia: number | null;
  cartaoVencimentoDia: number | null;
  cartaoContaPagamentoId: string | null;
};

/** Cheque especial (só conta corrente) e dados do cartão (só cartão de crédito). Campos do outro
 * tipo voltam vazios. A conta que paga o cartão é conferida no servidor (mesma empresa, corrente ativa). */
export function extrasDaConta(tipo: string, e: ExtrasContaInput): { ok: true; dados: ExtrasConta } | { ok: false; erro: string } {
  const dados: ExtrasConta = { chequeEspecialLimiteCentavos: null, chequeEspecialTaxaBp: null, cartaoFechamentoDia: null, cartaoVencimentoDia: null, cartaoContaPagamentoId: null };
  if (tipo === "CORRENTE") {
    if (e.limiteCentavos != null && (!Number.isSafeInteger(e.limiteCentavos) || e.limiteCentavos < 0)) return { ok: false, erro: "Limite do cheque especial inválido." };
    if (e.taxaBp != null) {
      if (e.limiteCentavos == null) return { ok: false, erro: "Informe o limite do cheque especial antes da taxa." };
      if (!Number.isInteger(e.taxaBp) || e.taxaBp < 0 || e.taxaBp > TAXA_MAX_CHEQUE_ESPECIAL_BP) return { ok: false, erro: "Taxa do cheque especial entre 0% e 8% ao mês (teto do Banco Central)." };
    }
    return { ok: true, dados: { ...dados, chequeEspecialLimiteCentavos: e.limiteCentavos, chequeEspecialTaxaBp: e.taxaBp } };
  }
  if (tipo === "CARTAO_CREDITO") {
    const dia = (d: number | null) => d != null && Number.isInteger(d) && d >= 1 && d <= 28;
    if (!dia(e.fechamentoDia) || !dia(e.vencimentoDia)) return { ok: false, erro: "Dia de fechamento e de vencimento do cartão de 1 a 28." };
    if (e.fechamentoDia === e.vencimentoDia) return { ok: false, erro: "Fechamento e vencimento do cartão em dias diferentes." };
    if (!e.contaPagamentoId) return { ok: false, erro: "Escolha a conta que paga a fatura do cartão." };
    return { ok: true, dados: { ...dados, cartaoFechamentoDia: e.fechamentoDia, cartaoVencimentoDia: e.vencimentoDia, cartaoContaPagamentoId: e.contaPagamentoId } };
  }
  return { ok: true, dados };
}

// ───────────── Contrapartes ─────────────

export const TIPOS_CONTRAPARTE = ["CLIENTE", "CONVENIO", "ADQUIRENTE", "FORNECEDOR", "PROFISSIONAL", "ORGAO_PUBLICO", "PACIENTE", "SOCIO", "FUNCIONARIO", "OUTRO"] as const;
export type TipoContraparte = (typeof TIPOS_CONTRAPARTE)[number];
export const ROTULO_TIPO_CONTRAPARTE: Record<TipoContraparte, string> = {
  CLIENTE: "Cliente",
  CONVENIO: "Convênio",
  ADQUIRENTE: "Adquirente (cartão)",
  FORNECEDOR: "Fornecedor",
  PROFISSIONAL: "Profissional",
  ORGAO_PUBLICO: "Órgão público",
  PACIENTE: "Paciente",
  SOCIO: "Sócio",
  FUNCIONARIO: "Funcionário",
  OUTRO: "Outro",
};

/** Formas de pagamento da conta a pagar, na ordem da tela (CONVENIO é só de recebimento). */
export const FORMAS_PAGAMENTO = {
  BOLETO: "Boleto",
  PIX: "Pix",
  TRANSFERENCIA: "Transferência",
  DEBITO_AUTOMATICO: "Débito automático",
  CARTAO_CREDITO: "Cartão de crédito",
  CARTAO_DEBITO: "Cartão de débito",
  DINHEIRO: "Dinheiro",
} as const;
export const ehFormaPagamento = (v: unknown): v is keyof typeof FORMAS_PAGAMENTO => typeof v === "string" && Object.hasOwn(FORMAS_PAGAMENTO, v);

/** Padrões do contato para a conta a pagar (1f). Conta ou centro fora dos ativos: quebrado, e nada
 * é aplicado (meio padrão confundiria mais que nenhum). */
export function padraoDoContato(c: { contaPadraoId: string | null; centroPadraoId: string | null }, contasAtivas: Set<string>, centrosAtivos: Set<string>) {
  const quebrado = (!!c.contaPadraoId && !contasAtivas.has(c.contaPadraoId)) || (!!c.centroPadraoId && !centrosAtivos.has(c.centroPadraoId));
  return { contaId: quebrado ? null : c.contaPadraoId, centroId: quebrado ? null : c.centroPadraoId, quebrado };
}

// ───────────── Papéis do sistema ─────────────

export const PAPEIS_SISTEMA = {
  IMPOSTO_SOBRE_RECEITA: "Imposto sobre a receita (DAS, ISS, PIS, COFINS)",
  IMPOSTO_SOBRE_LUCRO: "IR e CSLL",
  RETENCAO_ISS: "ISS retido",
  RETENCAO_IRRF: "IR retido",
  RETENCAO_PIS: "PIS retido",
  RETENCAO_COFINS: "COFINS retida",
  RETENCAO_CSLL: "CSLL retida",
  RETENCAO_INSS: "INSS retido",
  TARIFA_BANCARIA: "Tarifa bancária",
  TAXA_CARTAO: "Taxa de cartão",
  JUROS_PAGOS: "Juros pagos",
  JUROS_RECEBIDOS: "Juros recebidos",
  DESCONTO_CONCEDIDO: "Desconto concedido",
  DESCONTO_OBTIDO: "Desconto obtido",
  PRO_LABORE: "Pró-labore",
  DISTRIBUICAO_LUCROS: "Distribuição de lucros",
} as const;
export type PapelSistema = keyof typeof PAPEIS_SISTEMA;

/** Cada papel e a conta do plano que o tem (ou null: a automação daquele papel fica parada). */
export function papeisDoPlano(plano: { codigo: string; nome: string; papelSistema: string | null }[]) {
  return (Object.keys(PAPEIS_SISTEMA) as PapelSistema[]).map((papel) => {
    const conta = plano.find((p) => p.papelSistema === papel);
    return { papel, rotulo: PAPEIS_SISTEMA[papel], conta: conta ? { codigo: conta.codigo, nome: conta.nome } : null };
  });
}

// ───────────── Regime tributário ─────────────

export const REGIMES_TRIBUTARIOS = ["SIMPLES", "PRESUMIDO", "REAL", "PF_CARNE_LEAO"] as const;
export type RegimeTributario = (typeof REGIMES_TRIBUTARIOS)[number];
export const ROTULO_REGIME: Record<RegimeTributario, string> = {
  SIMPLES: "Simples Nacional",
  PRESUMIDO: "Lucro Presumido",
  REAL: "Lucro Real",
  PF_CARNE_LEAO: "Pessoa física (carnê-leão)",
};

/** Valor vindo do navegador → regime válido, ou null para "não informado". */
export function lerRegime(v: unknown): { ok: true; regime: RegimeTributario | null } | { ok: false } {
  if (v == null || v === "") return { ok: true, regime: null };
  return (REGIMES_TRIBUTARIOS as readonly unknown[]).includes(v) ? { ok: true, regime: v as RegimeTributario } : { ok: false };
}
