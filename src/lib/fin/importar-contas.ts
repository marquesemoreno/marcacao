import { lerDocumento } from "./cadastros";
import { chaveColuna, lerData, lerValor, type Planilha } from "./planilha";

/** 3d-2: importar contas em aberto (a pagar ou a receber) por planilha. Confere linha por linha
 * antes de gravar; a gravação passa pelas mesmas regras de quem digita a conta (salvarTitulo). */

export const MAX_CONTAS = 200;

const COLUNAS = {
  descricao: ["descricao", "historico"],
  contato: ["contato", "fornecedor", "cliente", "nome", "cnpj/cpf", "cpf/cnpj"],
  vencimento: ["vencimento", "data de vencimento", "venc"],
  valor: ["valor", "valor (r$)"],
  conta: ["conta", "conta do plano", "codigo", "plano"],
  documento: ["documento", "numero do documento", "numero", "n do documento", "nf"],
  emissao: ["emissao", "data de emissao"],
  competencia: ["competencia"],
};

export type Contato = { id: string; nome: string; documento: string | null; contaPadraoId: string | null; centroPadraoId: string | null };
export type ContaImportada = { descricao: string; contraparteId: string | null; vencimento: string; emissao: string; competencia: string; valorCentavos: number; contaId: string; centroCustoId: string | null; documentoNumero: string | null };
export type LinhaConta = { n: number; status: "NOVO" | "JA_EXISTE" | "REPETIDO" | "ERRO"; descricao: string; motivo?: string; dados?: ContaImportada };

/** O que torna uma conta "a mesma": contato, vencimento, valor e nº do documento. */
export const chaveConta = (contraparteId: string | null, vencimento: string, valorCentavos: number, documento: string | null) => [contraparteId ?? "", vencimento, valorCentavos, (documento ?? "").trim().toUpperCase()].join("|");

function lerCompetencia(s: string): string | null {
  const br = /^(\d{1,2})\/(\d{4})$/.exec(s);
  const iso = /^(\d{4})-(\d{2})$/.exec(s);
  const [a, mes] = br ? [br[2], br[1].padStart(2, "0")] : iso ? [iso[1], iso[2]] : [];
  return a && Number(mes) >= 1 && Number(mes) <= 12 ? `${a}-${mes}` : null;
}

/** `contas`: código do plano → id da conta, ou o motivo da recusa (grupo, inativa, lado errado). */
export function conferirContas(
  p: Planilha,
  base: { contatos: Contato[]; contas: Map<string, { id: string } | { erro: string }>; existentes: Set<string> },
): { erro: string | null; linhas: LinhaConta[] } {
  const col = Object.fromEntries(Object.entries(COLUNAS).map(([k, nomes]) => [k, nomes.find((n) => p.colunas.includes(n))])) as Record<keyof typeof COLUNAS, string | undefined>;
  if (!col.vencimento || !col.valor) return { erro: "A planilha precisa das colunas “vencimento” e “valor”.", linhas: [] };
  if (!p.linhas.length) return { erro: "A planilha não tem nenhuma linha.", linhas: [] };
  if (p.linhas.length > MAX_CONTAS) return { erro: "Até 200 contas por planilha.", linhas: [] };

  const porDoc = new Map(base.contatos.filter((c) => c.documento).map((c) => [c.documento!, c]));
  const porNome = new Map(base.contatos.map((c) => [chaveColuna(c.nome), c]));
  const vistas = new Map<string, number>();

  const linhas = p.linhas.map(({ n, campos }): LinhaConta => {
    const v = (k: keyof typeof COLUNAS) => (col[k] ? campos[col[k]!] : "");
    let descricao = v("descricao").slice(0, 200);
    const erro = (motivo: string): LinhaConta => ({ n, status: "ERRO", descricao, motivo });
    const vencimento = lerData(v("vencimento"));
    if (!vencimento) return erro("Vencimento inválido (use dd/mm/aaaa).");
    const valorCentavos = lerValor(v("valor"));
    if (!valorCentavos) return erro("Valor inválido (use 1.234,56).");
    const nomeContato = v("contato");
    const doc = nomeContato ? lerDocumento(nomeContato) : null;
    const contato = nomeContato ? ((doc && porDoc.get(doc.valor)) || porNome.get(chaveColuna(nomeContato))) : undefined;
    if (nomeContato && !contato) return erro(`Contato não cadastrado: ${nomeContato}. Importe os contatos primeiro.`);
    descricao ||= contato?.nome.slice(0, 200) ?? "";
    if (!descricao) return erro("Falta a descrição.");
    const codigo = v("conta");
    const conta = codigo ? base.contas.get(codigo) : undefined;
    if (codigo && !conta) return erro(`A conta ${codigo} não existe no plano.`);
    if (conta && "erro" in conta) return erro(conta.erro);
    const contaId = conta?.id ?? contato?.contaPadraoId;
    if (!contaId) return erro("Falta a conta do plano.");
    const emissao = v("emissao") ? lerData(v("emissao")) : vencimento;
    if (!emissao) return erro("Emissão inválida (use dd/mm/aaaa).");
    const competencia = v("competencia") ? lerCompetencia(v("competencia")) : emissao.slice(0, 7);
    if (!competencia) return erro("Competência inválida (use mm/aaaa).");
    const documentoNumero = v("documento").slice(0, 60) || null;

    const chave = chaveConta(contato?.id ?? null, vencimento, valorCentavos, documentoNumero);
    if (base.existentes.has(chave)) return { n, status: "JA_EXISTE", descricao, motivo: "Já lançada." };
    const primeira = vistas.get(chave);
    if (primeira) return { n, status: "REPETIDO", descricao, motivo: `Repete a linha ${primeira}.` };
    vistas.set(chave, n);
    return { n, status: "NOVO", descricao, dados: { descricao, contraparteId: contato?.id ?? null, vencimento, emissao, competencia, valorCentavos, contaId, centroCustoId: contato?.centroPadraoId ?? null, documentoNumero } };
  });
  return { erro: null, linhas };
}
