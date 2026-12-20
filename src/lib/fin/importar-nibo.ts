import { lerDocumento } from "./cadastros";
import { chaveConta } from "./importar-contas";
import { toCentavos } from "./money";
import { chaveColuna, lerData, type Planilha } from "./planilha";

/** Contas exportadas do Nibo (ARQUITETURA_BPO_FINANCEIRO.md §2.4): uma linha por categoria ×
 * centro de custo, e o Id repete quando a conta tem rateio. Cada Id vira uma conta. Arquivo com
 * tudo pago é o histórico: entra já pago e só antes do saldo inicial da conta bancária. */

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
  hoje: string;
  /** chaveCategoria do banco do Nibo → conta bancária; `desde` = data do saldo inicial. */
  bancos: Map<string, { id: string; apelido: string; desde: string; bloqueadoAte: string | null }>;
  /** Meses fechados (AAAA-MM). */
  fechados: Set<string>;
  /** origemNibo das contas que entraram e ainda não foram pagas. */
  emAberto: Set<string>;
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
  pago?: { data: string; contaBancariaId: string };
};
/** LIGAR: só falta dizer o banco ou a categoria; não é erro da planilha. */
export type LinhaNibo = { n: number; status: "NOVO" | "JA_EXISTE" | "LIGAR" | "ERRO"; descricao: string; motivo?: string; dados?: ContaNibo };
export type CategoriaNibo = { chave: string; nome: string; contas: number };

export const chaveCategoria = (s: string) => chaveColuna(s).slice(0, 180);
/** Também é a origem_id da conta; o lado entra na chave para um Id nunca confundir pagar com receber. */
export const origemNibo = (natureza: Natureza, id: string) => `${natureza}:${id}`;

/** Toda linha com data de pagamento: é o relatório de contas pagas (ou recebidas). */
export const ehHistorico = (p: Planilha) => p.linhas.every((l) => l.campos["data de pagamento"]);
const br = (d: string) => d.split("-").reverse().join("/");

const colunaValor = (p: Planilha) => p.colunas.find((c) => c.startsWith("valor categoria")) ?? p.colunas.find((c) => c === "valor");
export const ehNibo = (p: Planilha) => ["id", "vencimento", "categoria"].every((c) => p.colunas.includes(c)) && !!colunaValor(p);

function centavos(s: string): number | null {
  try {
    return toCentavos(s) || null;
  } catch {
    return null;
  }
}

export function conferirNibo(p: Planilha, base: BaseNibo): { erro: string | null; historico: boolean; linhas: LinhaNibo[]; categorias: CategoriaNibo[]; bancos: CategoriaNibo[] } {
  const recusa = (erro: string) => ({ erro, historico: false, linhas: [], categorias: [], bancos: [] });
  const colValor = colunaValor(p);
  if (!ehNibo(p) || !colValor) return recusa("O arquivo não tem as colunas da exportação do Nibo.");
  if (!p.linhas.length) return recusa("A planilha não tem nenhuma linha.");
  const pagar = base.natureza === "PAGAR";
  const historico = ehHistorico(p);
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
  const bancos = new Map<string, CategoriaNibo>();
  const contar = (mapa: Map<string, CategoriaNibo>, g: Linha[], campo: string) => {
    for (const [chave, texto] of new Map(g.map((l) => [chaveCategoria(l.campos[campo] ?? ""), l.campos[campo]]))) {
      if (!chave) continue;
      const c = mapa.get(chave);
      if (c) c.contas++;
      else mapa.set(chave, { chave, nome: texto.slice(0, 200), contas: 1 });
    }
  };
  const ordenar = (mapa: Map<string, CategoriaNibo>) => [...mapa.values()].sort((a, b) => b.contas - a.contas || a.nome.localeCompare(b.nome, "pt-BR"));
  const lerPagamento = (g: Linha[], competencia: string): { erro: string; ligar?: true } | { data: string; contaBancariaId: string } => {
    const { "data de pagamento": texto, banco = "" } = g[0].campos;
    if (g.some((l) => l.campos["data de pagamento"] !== texto || (l.campos.banco ?? "") !== banco)) return { erro: "Paga em mais de uma data ou banco: lance à mão." };
    const data = lerData(texto);
    if (!data) return { erro: "Data de pagamento inválida." };
    if (data > base.hoje) return { erro: "Data de pagamento no futuro." };
    if (!chaveCategoria(banco)) return { erro: "Falta o banco do pagamento." };
    const conta = base.bancos.get(chaveCategoria(banco));
    if (!conta) return { erro: `Ligue o banco “${banco}” a uma conta bancária.`, ligar: true };
    if (data >= conta.desde) return { erro: `${pagar ? "Paga" : "Recebida"} em ${br(data)}: a conta ${conta.apelido} começa no Conecta em ${br(conta.desde)} e dali em diante vale o extrato.` };
    if (conta.bloqueadoAte && data <= conta.bloqueadoAte) return { erro: `A conta ${conta.apelido} está com o saldo bloqueado até ${br(conta.bloqueadoAte)}.` };
    const fechado = [data.slice(0, 7), competencia.slice(0, 7)].find((m) => base.fechados.has(m));
    return fechado ? { erro: `O mês ${br(fechado)} está fechado.` } : { data, contaBancariaId: conta.id };
  };

  const linhas = [...grupos.values()].map((g): LinhaNibo => {
    const { n, campos } = g[0];
    const v = (k: string) => campos[k] ?? "";
    const nome = v("nome").slice(0, 200);
    const avulso = !nome || AVULSOS.has(chaveColuna(nome));
    const descricao = (v("descricao") || v("detalhamento") || nome || v("categoria")).slice(0, 200);
    const erro = (motivo: string): LinhaNibo => ({ n, status: "ERRO", descricao, motivo });
    const ligar = (motivo: string): LinhaNibo => ({ n, status: "LIGAR", descricao, motivo });
    contar(categorias, g, "categoria");
    if (historico) contar(bancos, g, "banco");

    if (!v("id")) return erro("Falta o Id do Nibo.");
    const id = v("id").slice(0, 60);
    const origem = origemNibo(base.natureza, id);
    if (base.importados.has(origem))
      return { n, status: "JA_EXISTE", descricao, motivo: historico && base.emAberto.has(origem) ? `Está em aberto no Conecta: registre o ${pagar ? "pagamento" : "recebimento"} nela.` : "Já importada do Nibo." };
    if (!historico && g.some((l) => l.campos["data de pagamento"])) return erro("Já paga ou recebida no Nibo.");
    const vencimento = lerData(v("vencimento"));
    if (!vencimento) return erro("Vencimento inválido.");
    const dataCompetencia = v("competencia") ? lerData(v("competencia")) : vencimento;
    if (!dataCompetencia) return erro("Competência inválida.");
    if (!descricao) return erro("Falta a descrição.");
    const pago = historico ? lerPagamento(g, dataCompetencia) : undefined;
    if (pago && "erro" in pago) return pago.ligar ? ligar(pago.erro) : erro(pago.erro);

    const rateio = new Map<string, ContaNibo["rateio"][number]>();
    for (const l of g) {
      if (l.valor === null) return erro(`Valor inválido na linha ${l.n}.`);
      if (pagar ? l.valor > 0 : l.valor < 0) return erro(`Valor com sinal trocado na linha ${l.n}.`);
      const chave = chaveCategoria(l.campos.categoria);
      if (!chave) return erro(`Falta a categoria na linha ${l.n}.`);
      const conta = base.categorias.get(chave);
      if (!conta) return ligar(`Ligue a categoria “${l.campos.categoria}” a uma conta do plano.`);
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
      dados: { id, descricao, contato, vencimento, emissao: dataCompetencia < vencimento ? dataCompetencia : vencimento, competencia: dataCompetencia.slice(0, 7), valorCentavos, documentoNumero, rateio: [...rateio.values()], ...(pago ? { pago } : {}) },
    };
  });
  return { erro: null, historico, linhas, categorias: ordenar(categorias), bancos: ordenar(bancos) };
}
