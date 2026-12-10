/** 3e: planilhas do mês para o contador. Caixa = o que entrou e saiu do banco (uma linha por
 * conta do rateio, mesma divisão da escada de caixa); competência = a parte das contas que cai
 * no mês, como na DRE. CSV com ; e BOM, que o Excel brasileiro abre direto. */
import { partesDoMovimento } from "./escada-caixa";

type TituloExport = { descricao: string; documentoNumero: string | null; contato: string; contatoDoc: string };
type RateioExport = { conta: string; centro: string | null; valorCentavos: number };
export type MovExport = {
  data: string;
  banco: string;
  /** tipo do movimento; `tipoBase` = o do movimento que o estorno desfaz (classifica igual). */
  tipo: string;
  tipoBase: string;
  valorCentavos: number;
  jurosCentavos: number;
  multaCentavos: number;
  descontoCentavos: number;
  descricao: string | null;
  conciliado: boolean;
  titulo: TituloExport | null;
  rateio: RateioExport[];
};
export type ApExport = {
  competencia: string;
  natureza: "PAGAR" | "RECEBER";
  emissao: string;
  vencimento: string | null;
  descricao: string;
  contato: string;
  contatoDoc: string;
  documentoNumero: string | null;
  conta: string;
  centro: string | null;
  valorCentavos: number;
  etapa: string;
  status: "ABERTO" | "PARCIAL" | "QUITADO";
};

export const CAB_CAIXA = ["Data", "Banco", "Tipo", "Descrição", "Contato", "CNPJ/CPF", "Nº documento", "Conta do plano", "Centro de custo", "Valor", "Juros", "Multa", "Desconto", "Conciliado"];
export const CAB_COMPETENCIA = ["Competência", "Natureza", "Emissão", "Vencimento", "Descrição", "Contato", "CNPJ/CPF", "Nº documento", "Conta do plano", "Centro de custo", "Valor no mês", "Situação"];

const NUMERO = /^-?[\d.]+,\d{2}$/;

/** Uma célula do CSV: texto que começa como fórmula vira texto (o Excel não executa); com ; aspas ou quebra, entre aspas. */
export function celula(v: string | null): string {
  let s = v ?? "";
  if (/^[=+\-@\t\r]/.test(s) && !NUMERO.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csv(cab: string[], linhas: (string | null)[][]): string {
  return "﻿" + [cab, ...linhas].map((l) => l.map(celula).join(";")).join("\r\n") + "\r\n";
}

/** CNPJ completo; CPF só com os 2 últimos dígitos (o resto fica cifrado no banco). */
export function docContato(c: { documento: string | null; cpfFinal: string | null } | null): string {
  if (c?.documento) return c.documento.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (c?.cpfFinal) return `***.***.***-${c.cpfFinal}`;
  return "";
}

const valor = (c: number) => (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const extra = (c: number) => (c ? valor(c) : "");
const data = (ymd: string) => ymd.split("-").reverse().join("/");
const TIPO: Record<string, string> = { TARIFA: "Tarifa", TRANSFERENCIA: "Transferência", AJUSTE: "Ajuste", ESTORNO: "Estorno", ANTECIPACAO: "Antecipação", ADIANTAMENTO: "Adiantamento" };

export function linhasCaixa(movs: MovExport[]): string[][] {
  return movs.flatMap((m) => {
    const tipo = m.tipo === "BAIXA" ? (m.valorCentavos > 0 ? "Recebimento" : "Pagamento") : (TIPO[m.tipo] ?? m.tipo);
    const t = m.titulo;
    const partes =
      m.tipoBase === "TRANSFERENCIA"
        ? [{ conta: "", valorCentavos: m.valorCentavos }]
        : partesDoMovimento({ id: "", data: m.data, descricao: null, tipo: m.tipoBase, valorCentavos: m.valorCentavos }, m.rateio.map((r) => ({ ...r, grupo: "RECEITA_BRUTA" as const })));
    return partes.map((p, i) => [
      data(m.data),
      m.banco,
      tipo,
      t?.descricao ?? m.descricao ?? "",
      t?.contato ?? "",
      t?.contatoDoc ?? "",
      t?.documentoNumero ?? "",
      p.conta,
      m.rateio[i]?.centro ?? "",
      valor(p.valorCentavos),
      i ? "" : extra(m.jurosCentavos),
      i ? "" : extra(m.multaCentavos),
      i ? "" : extra(m.descontoCentavos),
      m.conciliado ? "Sim" : "Não",
    ]);
  });
}

const FORA_DA_DRE = new Set(["RASCUNHO", "AGUARDANDO_APROVACAO", "REJEITADO", "CANCELADO"]);
const SITUACAO = {
  PAGAR: { ABERTO: "Em aberto", PARCIAL: "Paga em parte", QUITADO: "Paga" },
  RECEBER: { ABERTO: "Em aberto", PARCIAL: "Recebida em parte", QUITADO: "Recebida" },
};

export function linhasCompetencia(aps: ApExport[]): string[][] {
  return aps
    .filter((a) => !FORA_DA_DRE.has(a.etapa))
    .map((a) => [
      a.competencia.split("-").reverse().join("/"),
      a.natureza === "PAGAR" ? "A pagar" : "A receber",
      data(a.emissao),
      a.vencimento ? data(a.vencimento) : "",
      a.descricao,
      a.contato,
      a.contatoDoc,
      a.documentoNumero ?? "",
      a.conta,
      a.centro ?? "",
      valor(a.natureza === "PAGAR" ? -a.valorCentavos : a.valorCentavos),
      SITUACAO[a.natureza][a.status],
    ]);
}

/** Nomes para dentro do .zip: sem barra, e o repetido ganha (2), (3) antes da extensão. */
export function nomesUnicos(nomes: string[]): string[] {
  const vistos = new Map<string, number>();
  return nomes.map((bruto) => {
    const nome = bruto.replace(/[\\/]/g, "-");
    const n = (vistos.get(nome) ?? 0) + 1;
    vistos.set(nome, n);
    if (n === 1) return nome;
    const ponto = nome.lastIndexOf(".");
    return ponto > 0 ? `${nome.slice(0, ponto)} (${n})${nome.slice(ponto)}` : `${nome} (${n})`;
  });
}
