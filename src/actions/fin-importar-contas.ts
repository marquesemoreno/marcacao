"use server";

import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { decryptToken } from "@/lib/token-crypto";
import { planoDe } from "@/lib/fin/plano-entidade";
import { contaParaReceber } from "@/lib/fin/receber";
import { lerCsv } from "@/lib/fin/planilha";
import { chaveConta, conferirContas } from "@/lib/fin/importar-contas";
import { acaoTitulo, salvarTitulo } from "./fin-titulos";

/** 3d-2: importar contas em aberto por planilha CSV. A tela confere e depois manda gravar em
 * lotes de linhas (cada conta passa pelo salvarTitulo inteiro); cada lote reconfere a planilha,
 * então linha já gravada num lote anterior vira "já lançada" e não duplica. */

const MAX_TEXTO = 2_000_000;
const MAX_LOTE = 25;
type Natureza = "PAGAR" | "RECEBER";

async function conferir(texto: string, natureza: Natureza, entidadeId: string) {
  const plano = await planoDe(entidadeId);
  const [contatos, contas, titulos, erp] = await Promise.all([
    prisma.finContraparte.findMany({ where: { entidadeId, ativo: true }, select: { id: true, nome: true, documento: true, cpfCifrado: true, contaPadraoId: true, centroPadraoId: true } }),
    prisma.finPlanoConta.findMany({ where: { entidadeId: plano }, select: { id: true, codigo: true, grupoDre: true, aceitaLancamento: true, ativo: true } }),
    prisma.finTitulo.findMany({
      where: { entidadeId, natureza, etapa: { not: "CANCELADO" } },
      select: { contraparteId: true, documentoNumero: true, valorCentavos: true, parcelas: { where: { numero: 1 }, select: { vencimento: true } } },
    }),
    natureza === "RECEBER" ? prisma.finMapeamentoConta.findMany({ where: { entidadeId, origem: "ERP" }, select: { planoCodigo: true } }) : [],
  ]);
  const codigosErp = erp.map((m) => m.planoCodigo);
  const mapa = new Map<string, { id: string } | { erro: string }>(
    contas.map((c): [string, { id: string } | { erro: string }] => {
      if (!c.aceitaLancamento) return [c.codigo, { erro: `${c.codigo} é um grupo: escolha uma conta que aceita lançamento.` }];
      if (!c.ativo) return [c.codigo, { erro: `A conta ${c.codigo} está desativada.` }];
      const r = natureza === "RECEBER" ? contaParaReceber(c, codigosErp) : { ok: true as const };
      return [c.codigo, r.ok ? { id: c.id } : { erro: r.erro }];
    }),
  );
  return conferirContas(lerCsv(texto), {
    contas: mapa,
    contatos: contatos.map((c) => {
      let documento = c.documento;
      if (!documento && c.cpfCifrado) {
        try {
          documento = decryptToken(c.cpfCifrado);
        } catch {
          documento = null;
        }
      }
      return { id: c.id, nome: c.nome, documento, contaPadraoId: c.contaPadraoId, centroPadraoId: c.centroPadraoId };
    }),
    existentes: new Set(titulos.flatMap((t) => (t.parcelas[0] ? [chaveConta(t.contraparteId, t.parcelas[0].vencimento.toISOString().slice(0, 10), Number(t.valorCentavos), t.documentoNumero)] : []))),
  });
}

const valida = (texto: unknown, natureza: unknown): natureza is Natureza => typeof texto === "string" && texto.length <= MAX_TEXTO && (natureza === "PAGAR" || natureza === "RECEBER");

export async function conferirImportacaoContas(texto: string, natureza: Natureza, entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if (!valida(texto, natureza)) return { erro: "Planilha grande demais (até 2 MB).", linhas: [] };
  const r = await conferir(texto, natureza, ctx.entidadeId);
  return { erro: r.erro, linhas: r.linhas.map(({ n, status, descricao, motivo }) => ({ n, status, descricao, motivo })) };
}

/** Grava as linhas pedidas (até 25 por chamada) que ainda estão "NOVO" na conferência de agora.
 * Conta a pagar é enviada pela alçada, como a digitada: aprova sozinha ou vai para a gestão. */
export async function importarContas(
  texto: string,
  natureza: Natureza,
  lote: string,
  linhas: number[],
  entidadeId?: string,
): Promise<{ ok: true; criadas: number; aprovadas: number; falhas: { n: number; erro: string }[] } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if (!valida(texto, natureza)) return { ok: false, error: "Planilha grande demais (até 2 MB)." };
  if (!/^[a-z0-9-]{4,40}$/.test(String(lote)) || !Array.isArray(linhas) || linhas.length > MAX_LOTE) return { ok: false, error: "Pedido inválido." };
  const r = await conferir(texto, natureza, ctx.entidadeId);
  if (r.erro) return { ok: false, error: r.erro };
  const pedidas = new Set(linhas);
  let criadas = 0;
  let aprovadas = 0;
  const falhas: { n: number; erro: string }[] = [];
  for (const l of r.linhas) {
    if (!pedidas.has(l.n) || !l.dados) continue; // só a linha NOVO tem dados
    const d = l.dados;
    const s = await salvarTitulo(
      {
        natureza,
        descricao: d.descricao,
        contraparteId: d.contraparteId,
        documentoNumero: d.documentoNumero,
        dataEmissao: d.emissao,
        vencimento: d.vencimento,
        forma: null,
        linhaDigitavel: null,
        valorCentavos: d.valorCentavos,
        competenciaInicio: d.competencia,
        meses: 1,
        linhas: [{ contaId: d.contaId, centroCustoId: d.centroCustoId, bp: 10_000, valor: null }],
        planilha: { lote, linha: l.n },
      },
      entidadeId,
    );
    if (!s.ok || !s.id) {
      falhas.push({ n: l.n, erro: s.ok ? "Conta não gravada." : s.error });
      continue;
    }
    criadas++;
    if (natureza === "RECEBER") continue;
    const e = await acaoTitulo(s.id, "enviar_aprovacao", {}, entidadeId);
    if (!e.ok) falhas.push({ n: l.n, erro: `Lançada em rascunho, sem enviar para aprovação: ${e.error}` });
    else if (e.etapa === "APROVADO") aprovadas++;
  }
  if (criadas) await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.titulo.importar", entity: "FinTitulo", entityId: lote, before: null, after: { natureza, criadas, aprovadas, falhas: falhas.length } }).catch(() => {});
  return { ok: true, criadas, aprovadas, falhas };
}
