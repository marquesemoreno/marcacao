/** Caixa de entrada de documentos (B3, §4.1): junta o que foi lido do arquivo — boleto por
 * algoritmo, XML de NFS-e, IA no resto —, diz a confiança e o que falta, e monta a conta a
 * pagar em rascunho. Regra de precedência: XML > algoritmo > IA (a IA só completa). */
import type { Boleto } from "./boleto";
import { validarCnpj } from "./cadastros";
import { formatBRL } from "./money";

export type Fonte = "XML" | "ALGORITMO" | "IA";

export type Extraido = {
  tipo: "BOLETO" | "NFSE" | "OUTRO";
  valorCentavos?: number;
  vencimento?: string;
  emissao?: string;
  linhaDigitavel?: string;
  banco?: string;
  emissorCnpj?: string;
  emissorNome?: string;
  numero?: string;
  descricao?: string;
  fontes: { valor?: Fonte; vencimento?: Fonte };
};

/** O que a IA devolve (campos opcionais; nunca inventa). */
export type CamposIa = {
  valorCentavos?: number | null;
  vencimento?: string | null;
  emissao?: string | null;
  emissorCnpj?: string | null;
  emissorNome?: string | null;
  numero?: string | null;
  descricao?: string | null;
  linhaDigitavel?: string | null;
};

export type NotaRecebida = {
  numero: string | null;
  emissao: string;
  prestadorDocumento: string | null;
  valorServicoCentavos: number;
  descricao: string | null;
};

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const data = (s?: string | null) => (s && DATA.test(s.slice(0, 10)) ? s.slice(0, 10) : undefined);
const cnpj = (s?: string | null) => {
  const d = (s ?? "").replace(/\D/g, "");
  return d.length === 14 && validarCnpj(d) ? d : undefined;
};
const texto = (s?: string | null, max = 120) => (s && s.trim() ? s.trim().slice(0, max) : undefined);

export function combinarLeitura({ boleto, nota, ia }: { boleto?: Boleto | null; nota?: NotaRecebida | null; ia?: CamposIa | null }) {
  const e: Extraido = { tipo: nota ? "NFSE" : boleto ? "BOLETO" : "OUTRO", fontes: {} };
  const avisos: string[] = [];

  if (nota) {
    e.numero = texto(nota.numero, 40);
    e.emissao = data(nota.emissao);
    e.emissorCnpj = cnpj(nota.prestadorDocumento);
    e.descricao = texto(nota.descricao, 200);
    if (nota.valorServicoCentavos > 0) {
      e.valorCentavos = nota.valorServicoCentavos;
      e.fontes.valor = "XML";
    }
  }
  if (boleto) {
    e.linhaDigitavel = boleto.linha;
    if (boleto.banco) e.banco = boleto.banco;
    if (boleto.valorCentavos && e.valorCentavos === undefined) {
      e.valorCentavos = boleto.valorCentavos;
      e.fontes.valor = "ALGORITMO";
    }
    if (boleto.vencimento) {
      e.vencimento = boleto.vencimento;
      e.fontes.vencimento = "ALGORITMO";
    }
  }
  if (ia) {
    const v = ia.valorCentavos && ia.valorCentavos > 0 ? Math.round(ia.valorCentavos) : undefined;
    if (v !== undefined) {
      if (e.valorCentavos === undefined) {
        e.valorCentavos = v;
        e.fontes.valor = "IA";
      } else if (v !== e.valorCentavos) avisos.push(`A IA leu ${formatBRL(v)}; ficou ${formatBRL(e.valorCentavos)}, lido do ${e.fontes.valor === "XML" ? "XML" : "código do boleto"}.`);
    }
    const venc = data(ia.vencimento);
    if (venc && !e.vencimento) {
      e.vencimento = venc;
      e.fontes.vencimento = "IA";
    }
    e.emissao ??= data(ia.emissao);
    e.emissorCnpj ??= cnpj(ia.emissorCnpj);
    e.emissorNome ??= texto(ia.emissorNome);
    e.numero ??= texto(ia.numero, 40);
    e.descricao ??= texto(ia.descricao, 200);
  }

  const faltando: ("valor" | "vencimento")[] = [];
  if (e.valorCentavos === undefined) faltando.push("valor");
  if (e.vencimento === undefined) faltando.push("vencimento");

  // Confiança (pontos-base): o que foi conferido por dígito/XML pesa mais que a IA.
  const peso = (f?: Fonte) => (f === "XML" || f === "ALGORITMO" ? 5000 : f === "IA" ? 3000 : 0);
  let confiancaBp = peso(e.fontes.valor) + peso(e.fontes.vencimento);
  if (e.tipo === "NFSE" && e.fontes.valor === "XML" && !e.vencimento) confiancaBp = 8000; // nota sem boleto: vence na emissão até alguém dizer
  if (avisos.length) confiancaBp = Math.min(confiancaBp, 8500);
  if (e.emissorCnpj && confiancaBp > 0) confiancaBp = Math.min(10000, confiancaBp + 300);
  return { extraido: e, confiancaBp: Math.min(confiancaBp, 9800), faltando, avisos };
}

export type SugestaoTitulo = {
  descricao: string;
  contraparteId: string | null;
  documentoNumero: string | null;
  valorCentavos: number | null;
  emissao: string;
  vencimento: string;
  competencia: string;
  linhaDigitavel: string | null;
  forma: "BOLETO" | null;
};

/** Conta a pagar em rascunho a partir do documento; fornecedor casado pelo CNPJ. */
export function sugestaoTitulo(e: Extraido, contrapartes: { id: string; documento: string | null }[], hoje: string): SugestaoTitulo {
  const emissao = e.emissao ?? hoje;
  const contraparteId = e.emissorCnpj ? (contrapartes.find((c) => c.documento === e.emissorCnpj)?.id ?? null) : null;
  const descricao = e.emissorNome ?? (e.tipo === "NFSE" && e.numero ? `NFS-e ${e.numero}` : e.descricao?.slice(0, 80)) ?? (e.banco ? `Boleto banco ${e.banco}` : "Documento da caixa de entrada");
  return {
    descricao,
    contraparteId,
    documentoNumero: e.numero ?? null,
    valorCentavos: e.valorCentavos ?? null,
    emissao,
    vencimento: e.vencimento ?? emissao,
    competencia: emissao.slice(0, 7),
    linhaDigitavel: e.linhaDigitavel ?? null,
    forma: e.linhaDigitavel ? "BOLETO" : null,
  };
}

// ───────────── Status do documento ─────────────

export const STATUS_DOC = ["RECEBIDO", "LIDO", "PENDENTE_INFO", "CLASSIFICADO", "DUPLICADO", "DESCARTADO"] as const;
export type StatusDoc = (typeof STATUS_DOC)[number];
export type EventoDoc = "ler" | "pedir_info" | "responder" | "classificar" | "descartar" | "restaurar" | "duplicado";

export const ROTULO_STATUS_DOC: Record<StatusDoc, string> = {
  RECEBIDO: "Recebido",
  LIDO: "Lido",
  PENDENTE_INFO: "Esperando informação",
  CLASSIFICADO: "Virou conta",
  DUPLICADO: "Duplicado",
  DESCARTADO: "Descartado",
};

const TRANS_DOC: Record<StatusDoc, Partial<Record<EventoDoc, StatusDoc>>> = {
  RECEBIDO: { ler: "LIDO", pedir_info: "PENDENTE_INFO", classificar: "CLASSIFICADO", descartar: "DESCARTADO", duplicado: "DUPLICADO" },
  LIDO: { pedir_info: "PENDENTE_INFO", classificar: "CLASSIFICADO", descartar: "DESCARTADO", duplicado: "DUPLICADO" },
  PENDENTE_INFO: { responder: "LIDO", classificar: "CLASSIFICADO", descartar: "DESCARTADO" },
  CLASSIFICADO: {},
  DUPLICADO: {},
  DESCARTADO: { restaurar: "LIDO" },
};

export function transicaoDocumento(de: StatusDoc, evento: EventoDoc): { ok: true; destino: StatusDoc } | { ok: false; erro: string } {
  const destino = TRANS_DOC[de]?.[evento];
  return destino ? { ok: true, destino } : { ok: false, erro: `Documento ${ROTULO_STATUS_DOC[de]?.toLowerCase() ?? de} não pode ir por esse caminho.` };
}

// ───────────── Arquivo ─────────────

export const TAMANHO_MAX_DOC = 15 * 1024 * 1024;

export function tipoPorArquivo(f: { name: string; type: string; size: number }): { ok: true; formato: "IMAGEM" | "PDF" | "XML" } | { ok: false; erro: string } {
  if (f.size <= 0) return { ok: false, erro: "Arquivo vazio." };
  if (f.size > TAMANHO_MAX_DOC) return { ok: false, erro: "Arquivo maior que 15 MB." };
  const nome = f.name.toLowerCase();
  if (/^image\/(jpeg|png|webp|heic|heif)$/.test(f.type)) return { ok: true, formato: "IMAGEM" };
  if (f.type === "application/pdf" || nome.endsWith(".pdf")) return { ok: true, formato: "PDF" };
  if (f.type === "text/xml" || f.type === "application/xml" || nome.endsWith(".xml")) return { ok: true, formato: "XML" };
  return { ok: false, erro: "Envie foto (JPG, PNG), PDF ou XML da nota." };
}
