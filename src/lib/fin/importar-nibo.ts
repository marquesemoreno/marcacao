import { lerDocumento } from "./cadastros";
import { chaveConta } from "./importar-contas";
import { toCentavos } from "./money";
import { chaveColuna, lerData, type Planilha } from "./planilha";

/** Contas em aberto exportadas do Nibo (ARQUITETURA_BPO_FINANCEIRO.md §2.4): uma linha por
 * categoria × centro de custo, e o Id repete quando a conta tem rateio. Cada Id vira uma conta. */

export const MAX_NIBO = 1000;
const AVULSOS = new Set(["fornecedor avulso", "cliente avulso"]);

type Natureza = "PAGAR" | "RECEBER";
type Documento = { tipo: "CPF" | "CNPJ"; valor: string };
export type BaseNibo = {
  natureza: Natureza;
  /** chaveCategoria → conta do plano, ou por que a conta ligada não serve. */
  categorias: Map<string, { id: string } | { erro: string }>;
  contatos: { id: string; nome: string; documento: string | null }[];
  centros: { id: string; nome: string }[];
  /** origemNibo das contas que já entraram. */
  importados: Set<string>;
  /** chaveConta das contas lançadas por outro caminho. */
  existentes: Set<string>;
};
export type ContaNibo = {
  id: string;
  descricao: string;
  contato: { id: string } | { novo: { nome: string; documento: Documento | null } } | null;
  vencimento: string;
  emissao: string;
  competencia: string;
  valorCentavos: number;
  documentoNumero: string | null;
  rateio: { contaId: string; centro: { id: string } | { novo: string } | null; valor: number }[];
};
export type LinhaNibo = { n: number; status: "NOVO" | "JA_EXISTE" | "ERRO"; descricao: string; motivo?: string; dados?: ContaNibo };
export type CategoriaNibo = { chave: string; nome: string; contas: number };

export const chaveCategoria = (s: string) => chaveColuna(s).slice(0, 180);
/** Também é a origem_id da conta; o lado entra na chave para um Id nunca confundir pagar com receber. */
export const origemNibo = (natureza: Natureza, id: string) => `${natureza}:${id}`;

const colunaValor = (p: Planilha) => p.colunas.find((c) => c.startsWith("valor categoria")) ?? p.colunas.find((c) => c === "valor");
export const ehNibo = (p: Planilha) => ["id", "vencimento", "categoria"].every((c) => p.colunas.includes(c)) && !!colunaValor(p);

function centavos(s: string): number | null {
  try {
    return toCentavos(s) || null;
  } catch {
    return null;
  }
}

export function conferirNibo(p: Planilha, base: BaseNibo): { erro: string | null; linhas: LinhaNibo[]; categorias: CategoriaNibo[] } {
  const recusa = (erro: string) => ({ erro, linhas: [], categorias: [] });
  const colValor = colunaValor(p);
  if (!ehNibo(p) || !colValor) return recusa("O arquivo não tem as colunas da exportação do Nibo.");
  if (!p.linhas.length) return recusa("A planilha não tem nenhuma linha.");
  const pagar = base.natureza === "PAGAR";
  if (p.linhas.every((l) => l.campos["data de pagamento"])) return recusa("Este arquivo é de contas já pagas ou recebidas. Exporte do Nibo as contas em aberto.");
  const valores = p.linhas.map((l) => centavos(l.campos[colValor]));
  const lidos = valores.filter((v) => v !== null);
  if (lidos.length && lidos.every((v) => (pagar ? v > 0 : v < 0)))
    return recusa(pagar ? "Este arquivo parece ser de contas a receber (valores positivos). Importe em Contas a receber." : "Este arquivo parece ser de contas a pagar (valores negativos). Importe em Contas a pagar.");

  type Linha = { n: number; campos: Record<string, string>; valor: number | null };
  const grupos = new Map<string, Linha[]>();
  p.linhas.forEach((l, i) => {
    const chave = l.campos.id || `sem-id:${l.n}`;
    const linha = { ...l, valor: valores[i] };
    const g = grupos.get(chave);
    if (g) g.push(linha);
    else grupos.set(chave, [linha]);
  });
  if (grupos.size > MAX_NIBO) return recusa("Até 1.000 contas por arquivo: exporte do Nibo um período menor.");

  const porDoc = new Map(base.contatos.filter((c) => c.documento).map((c) => [c.documento!, c]));
  const porNome = new Map(base.contatos.map((c) => [chaveColuna(c.nome), c]));
  const centros = new Map(base.centros.map((c) => [chaveColuna(c.nome), c.id]));
  const categorias = new Map<string, CategoriaNibo>();

  const linhas = [...grupos.values()].map((g): LinhaNibo => {
    const { n, campos } = g[0];
    const v = (k: string) => campos[k] ?? "";
    const nome = v("nome").slice(0, 200);
    const avulso = !nome || AVULSOS.has(chaveColuna(nome));
    const descricao = (v("descricao") || v("detalhamento") || nome || v("categoria")).slice(0, 200);
    const erro = (motivo: string): LinhaNibo => ({ n, status: "ERRO", descricao, motivo });
    for (const [chave, texto] of new Map(g.map((l) => [chaveCategoria(l.campos.categoria), l.campos.categoria]))) {
      if (!chave) continue;
      const c = categorias.get(chave);
      if (c) c.contas++;
      else categorias.set(chave, { chave, nome: texto.slice(0, 200), contas: 1 });
    }

    if (!v("id")) return erro("Falta o Id do Nibo.");
    const id = v("id").slice(0, 60);
    if (base.importados.has(origemNibo(base.natureza, id))) return { n, status: "JA_EXISTE", descricao, motivo: "Já importada do Nibo." };
    if (g.some((l) => l.campos["data de pagamento"])) return erro("Já paga ou recebida no Nibo.");
    const vencimento = lerData(v("vencimento"));
    if (!vencimento) return erro("Vencimento inválido.");
    const dataCompetencia = v("competencia") ? lerData(v("competencia")) : vencimento;
    if (!dataCompetencia) return erro("Competência inválida.");
    if (!descricao) return erro("Falta a descrição.");

    const rateio = new Map<string, ContaNibo["rateio"][number]>();
    for (const l of g) {
      if (l.valor === null) return erro(`Valor inválido na linha ${l.n}.`);
      if (pagar ? l.valor > 0 : l.valor < 0) return erro(`Valor com sinal trocado na linha ${l.n}.`);
      const chave = chaveCategoria(l.campos.categoria);
      if (!chave) return erro(`Falta a categoria na linha ${l.n}.`);
      const conta = base.categorias.get(chave);
      if (!conta) return erro(`Ligue a categoria “${l.campos.categoria}” a uma conta do plano.`);
      if ("erro" in conta) return erro(conta.erro);
      const nomeCentro = (l.campos["centro de custo"] ?? "").slice(0, 120).trim();
      const centroId = centros.get(chaveColuna(nomeCentro));
      const centro = !nomeCentro ? null : centroId ? { id: centroId } : { novo: nomeCentro };
      const k = `${conta.id}|${chaveColuna(nomeCentro)}`;
      const valor = Math.abs(l.valor);
      const ja = rateio.get(k);
      if (ja) ja.valor += valor;
      else rateio.set(k, { contaId: conta.id, centro, valor });
    }
    if (rateio.size > 30) return erro("Rateio com mais de 30 linhas.");

    const documento = lerDocumento(v("cpf/cnpj"));
    const mesmoNome = avulso ? undefined : porNome.get(chaveColuna(nome));
    // Mesmo nome com outro documento é outra pessoa.
    const achado = (documento && porDoc.get(documento.valor)) || (mesmoNome && !(documento && mesmoNome.documento) ? mesmoNome : null);
    const contato = achado ? { id: achado.id } : avulso ? null : { novo: { nome, documento } };
    const valorCentavos = [...rateio.values()].reduce((s, r) => s + r.valor, 0);
    const documentoNumero = (v("numero nfs-e") || v("referencia")).slice(0, 60) || null;
    if (base.existentes.has(chaveConta(achado?.id ?? null, vencimento, valorCentavos, documentoNumero))) return { n, status: "JA_EXISTE", descricao, motivo: "Já lançada no Conecta." };
    return {
      n,
      status: "NOVO",
      descricao,
      dados: { id, descricao, contato, vencimento, emissao: dataCompetencia < vencimento ? dataCompetencia : vencimento, competencia: dataCompetencia.slice(0, 7), valorCentavos, documentoNumero, rateio: [...rateio.values()] },
    };
  });
  return { erro: null, linhas, categorias: [...categorias.values()].sort((a, b) => b.contas - a.contas || a.nome.localeCompare(b.nome, "pt-BR")) };
}
