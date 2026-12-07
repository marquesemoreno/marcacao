import { lerDocumento, ROTULO_TIPO_CONTRAPARTE, TIPOS_CONTRAPARTE, type TipoContraparte } from "./cadastros";
import { chaveColuna, type Planilha } from "./planilha";

/** 3d-1: importar contatos (fornecedores, clientes…) por planilha. Confere linha por linha antes
 * de gravar; quem já existe (mesmo documento, ou mesmo nome quando não há documento) é pulado. */

export const MAX_LINHAS = 2000;

const COLUNAS = {
  nome: ["nome", "razao social", "nome fantasia", "fornecedor", "cliente", "contato"],
  tipo: ["tipo"],
  documento: ["cnpj/cpf", "cpf/cnpj", "documento", "cnpj", "cpf"],
  email: ["e-mail", "email"],
  telefone: ["telefone", "celular", "fone", "whatsapp"],
};

export type ContatoImportado = { tipo: TipoContraparte; nome: string; documento: { tipo: "CPF" | "CNPJ"; valor: string } | null; email: string | null; telefone: string | null };
export type LinhaConferida = { n: number; status: "NOVO" | "JA_EXISTE" | "REPETIDO" | "ERRO"; nome: string; motivo?: string; dados?: ContatoImportado };

function lerTipo(s: string): TipoContraparte | null {
  if (!s) return "FORNECEDOR";
  const k = chaveColuna(s);
  return TIPOS_CONTRAPARTE.find((t) => [t, ROTULO_TIPO_CONTRAPARTE[t]].some((x) => chaveColuna(x) === k)) ?? null;
}

/** `existentes`: contatos já cadastrados, com o documento em claro (CNPJ, ou CPF decifrado). */
export function conferirContatos(p: Planilha, existentes: { nome: string; documento: string | null }[]): { erro: string | null; linhas: LinhaConferida[] } {
  const col = Object.fromEntries(Object.entries(COLUNAS).map(([k, nomes]) => [k, nomes.find((n) => p.colunas.includes(n))])) as Record<keyof typeof COLUNAS, string | undefined>;
  if (!col.nome) return { erro: "A planilha precisa de uma coluna “nome”.", linhas: [] };
  if (!p.linhas.length) return { erro: "A planilha não tem nenhuma linha.", linhas: [] };
  if (p.linhas.length > MAX_LINHAS) return { erro: "Até 2.000 linhas por planilha.", linhas: [] };

  const porDoc = new Map(existentes.filter((e) => e.documento).map((e) => [e.documento!, e.nome]));
  const porNome = new Map(existentes.map((e) => [chaveColuna(e.nome), e.nome]));
  const vistos = new Map<string, number>(); // chave → nº da 1ª linha da planilha

  const linhas = p.linhas.map(({ n, campos }): LinhaConferida => {
    const v = (k: keyof typeof COLUNAS) => (col[k] ? campos[col[k]!] : "");
    const nome = v("nome").slice(0, 200);
    const erro = (motivo: string): LinhaConferida => ({ n, status: "ERRO", nome, motivo });
    if (!nome) return erro("Falta o nome.");
    const documento = v("documento") ? lerDocumento(v("documento")) : null;
    if (v("documento") && !documento) return erro("CPF ou CNPJ inválido.");
    const email = v("email").slice(0, 200) || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return erro("E-mail inválido.");
    const tipo = lerTipo(v("tipo"));
    if (!tipo) return erro(`Tipo desconhecido: ${v("tipo")}.`);

    const ja = documento ? porDoc.get(documento.valor) : porNome.get(chaveColuna(nome));
    if (ja !== undefined) return { n, status: "JA_EXISTE", nome, motivo: `Já cadastrado (${ja}).` };
    const chave = documento ? `d:${documento.valor}` : `n:${chaveColuna(nome)}`;
    const primeira = vistos.get(chave);
    if (primeira) return { n, status: "REPETIDO", nome, motivo: `Repete a linha ${primeira}.` };
    vistos.set(chave, n);
    return { n, status: "NOVO", nome, dados: { tipo, nome, documento, email, telefone: v("telefone").slice(0, 30) || null } };
  });
  return { erro: null, linhas };
}
