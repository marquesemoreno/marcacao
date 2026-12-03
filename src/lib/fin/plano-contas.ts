/** Regras de edição do plano de contas da empresa (Fatia 1b). Puras: quem grava confere
 * permissão e lê o banco (plano-entidade.ts). Códigos são estáveis: conta nova recebe o próximo
 * código livre e nenhuma conta muda de código. */
import { DRE_GROUPS, TIPOS_FLUXO, normalizarTexto, parentCode } from "./chart-of-accounts";

/** Ordem de código número a número: 1.2 antes de 1.10. */
export function compararCodigo(a: string, b: string): number {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === undefined) return -1;
    if (y[i] === undefined) return 1;
    if (x[i] !== y[i]) return x[i] - y[i];
  }
  return 0;
}

/** Próximo código livre dentro de `pai` ("4.2" → "4.2.10"). 3º nível com dois dígitos.
 * null: o pai já é do 3º nível ou chegou a 99. */
export function proximoCodigo(pai: string, existentes: string[]): string | null {
  const nivel = pai.split(".").length + 1;
  if (nivel > 3) return null;
  const maior = existentes
    .filter((c) => parentCode(c) === pai)
    .map((c) => Number(c.slice(pai.length + 1)))
    .reduce((m, n) => Math.max(m, n), 0);
  const n = maior + 1;
  if (n > 99) return null;
  return `${pai}.${nivel === 3 ? String(n).padStart(2, "0") : n}`;
}

/** Texto livre da tela → palavras-chave gravadas: por vírgula ou linha, sem acento, minúsculas. */
export function normalizarPalavras(texto: string): string[] {
  const palavras = texto
    .split(/[,\n]/)
    .map((p) => normalizarTexto(p).slice(0, 40))
    .filter(Boolean);
  return [...new Set(palavras)].slice(0, 20);
}

type ContaAtual = { aceitaLancamento: boolean; papelSistema: string | null; grupoDre: string; tipoFluxo: string | null };
type Mudanca = { nome?: string; grupoDre?: string; tipoFluxo?: string; ativo?: boolean };

/** Erro para mostrar, ou null se a mudança pode ser gravada. `temLancamento`: algum rateio de
 * título já usa a conta — mudar grupo ou tipo de fluxo reescreveria meses já vistos. */
export function validarEdicao(conta: ContaAtual, m: Mudanca, temLancamento: boolean): string | null {
  if (m.nome !== undefined && !m.nome.trim()) return "Dê um nome à conta.";
  if (m.grupoDre !== undefined && !(DRE_GROUPS as readonly string[]).includes(m.grupoDre)) return "Grupo da DRE inválido.";
  if (m.tipoFluxo !== undefined && !(TIPOS_FLUXO as readonly string[]).includes(m.tipoFluxo)) return "Tipo de fluxo inválido.";
  const mudaClassificacao = (m.grupoDre !== undefined && m.grupoDre !== conta.grupoDre) || (m.tipoFluxo !== undefined && m.tipoFluxo !== conta.tipoFluxo);
  if (conta.papelSistema && (mudaClassificacao || m.ativo === false)) return "Conta do sistema: a automação usa esta conta, então ela não muda de grupo nem é desativada.";
  if (m.tipoFluxo !== undefined && !conta.aceitaLancamento) return "Grupo não tem tipo de fluxo; ajuste nas contas dele.";
  if (m.ativo === false && !conta.aceitaLancamento) return "Só conta final se desativa; um grupo some quando todas as contas dele forem desativadas.";
  if (mudaClassificacao && temLancamento) return "Esta conta já tem lançamento: mudar o grupo ou o tipo de fluxo mudaria meses já vistos. Crie outra conta.";
  return null;
}

type RateioPadrao = { nome: string; contaId: string | null; linhas: unknown };

/** Rateio padrão aponta para a conta no campo, no nome "padrao:<conta>" e em cada linha. */
export function trocarContasRateioPadrao(r: RateioPadrao, mapa: Map<string, string>): { nome: string; contaId: string | null; linhas: unknown[] } {
  const troca = (id: string | null) => (id && mapa.get(id)) || id;
  const linhas = (Array.isArray(r.linhas) ? r.linhas : []).map((l) =>
    l && typeof l === "object" && "contaId" in l && typeof l.contaId === "string" ? { ...l, contaId: troca(l.contaId) } : l,
  );
  const nome = r.nome.startsWith("padrao:") ? `padrao:${troca(r.nome.slice(7))}` : r.nome;
  return { nome, contaId: troca(r.contaId), linhas };
}
