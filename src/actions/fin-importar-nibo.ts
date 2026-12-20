"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { decryptToken, encryptToken } from "@/lib/token-crypto";
import { chartDe, planoDe } from "@/lib/fin/plano-entidade";
import { suggestChartCode } from "@/lib/fin/account-suggest";
import { serveParaSaida, type DreGroup } from "@/lib/fin/chart-of-accounts";
import { contaParaReceber } from "@/lib/fin/receber";
import { lerCsv } from "@/lib/fin/planilha";
import { chaveConta } from "@/lib/fin/importar-contas";
import { chaveCategoria, conferirNibo, origemNibo } from "@/lib/fin/importar-nibo";
import { acaoTitulo, salvarTitulo } from "./fin-titulos";

/** Contas em aberto exportadas do Nibo. Como na planilha comum, a tela confere e manda gravar em
 * lotes, e cada lote reconfere o arquivo. A ligação categoria → conta fica salva por empresa. */

const MAX_TEXTO = 2_000_000;
const MAX_LOTE = 25;
type Natureza = "PAGAR" | "RECEBER";

const valida = (texto: unknown, natureza: unknown): natureza is Natureza => typeof texto === "string" && texto.length <= MAX_TEXTO && (natureza === "PAGAR" || natureza === "RECEBER");
/** A mesma categoria pode ir para contas diferentes a pagar e a receber. */
const chaveLigacao = (natureza: Natureza, chave: string) => `${natureza}:${chave}`;
const chaveNovo = (c: { nome: string; documento: { valor: string } | null }) => c.documento?.valor ?? chaveCategoria(c.nome);

/** Por que a conta do plano não serve para este lado, ou null. */
function recusaConta(c: { codigo: string; grupoDre: string; aceitaLancamento: boolean; ativo: boolean }, natureza: Natureza, codigosErp: string[]): string | null {
  if (!c.aceitaLancamento) return `${c.codigo} é um grupo: escolha uma conta que aceita lançamento.`;
  if (!c.ativo) return `A conta ${c.codigo} está desativada.`;
  if (natureza === "PAGAR") return serveParaSaida(c.grupoDre as DreGroup) ? null : `A conta ${c.codigo} não recebe conta a pagar.`;
  const r = contaParaReceber(c, codigosErp);
  return r.ok ? null : r.erro;
}

async function conferir(texto: string, natureza: Natureza, entidadeId: string) {
  const plano = await planoDe(entidadeId);
  const [contatos, centros, contas, titulos, ligacoes] = await Promise.all([
    // Inativo também conta, senão a importação criaria o mesmo contato de novo; no mesmo nome, o ativo ganha.
    prisma.finContraparte.findMany({ where: { entidadeId }, orderBy: { ativo: "asc" }, select: { id: true, nome: true, documento: true, cpfCifrado: true } }),
    prisma.finCentroCusto.findMany({ where: { entidadeId }, orderBy: { ativo: "asc" }, select: { id: true, nome: true } }),
    prisma.finPlanoConta.findMany({ where: { entidadeId: plano }, select: { id: true, codigo: true, nome: true, grupoDre: true, aceitaLancamento: true, ativo: true } }),
    prisma.finTitulo.findMany({
      where: { entidadeId, natureza },
      select: { origem: true, origemId: true, etapa: true, contraparteId: true, documentoNumero: true, valorCentavos: true, parcelas: { where: { numero: 1 }, select: { vencimento: true } } },
    }),
    prisma.finMapeamentoConta.findMany({ where: { entidadeId }, select: { origem: true, contaOrigemId: true, planoCodigo: true } }),
  ]);
  const codigosErp = ligacoes.filter((l) => l.origem === "ERP").map((l) => l.planoCodigo);
  const porCodigo = new Map(contas.map((c) => [c.codigo, c]));
  const prefixo = chaveLigacao(natureza, "");
  const salvas = new Map(ligacoes.flatMap((l): [string, string][] => (l.origem === "NIBO" && l.contaOrigemId.startsWith(prefixo) ? [[l.contaOrigemId.slice(prefixo.length), l.planoCodigo]] : [])));
  const categorias = new Map(
    [...salvas].map(([chave, codigo]): [string, { id: string } | { erro: string }] => {
      const c = porCodigo.get(codigo);
      if (!c) return [chave, { erro: `A conta ${codigo} não existe no plano.` }];
      const erro = recusaConta(c, natureza, codigosErp);
      return [chave, erro ? { erro } : { id: c.id }];
    }),
  );
  const r = conferirNibo(lerCsv(texto), {
    natureza,
    categorias,
    contatos: contatos.map((c) => {
      let documento = c.documento;
      if (!documento && c.cpfCifrado) {
        try {
          documento = decryptToken(c.cpfCifrado);
        } catch {
          documento = null;
        }
      }
      return { id: c.id, nome: c.nome, documento };
    }),
    centros,
    // Conta do Nibo cancelada aqui continua marcada: reimportar não a traz de volta.
    importados: new Set(titulos.flatMap((t) => (t.origem === "NIBO" && t.origemId ? [t.origemId] : []))),
    existentes: new Set(
      titulos.flatMap((t) => (t.origem !== "NIBO" && t.etapa !== "CANCELADO" && t.parcelas[0] ? [chaveConta(t.contraparteId, t.parcelas[0].vencimento.toISOString().slice(0, 10), Number(t.valorCentavos), t.documentoNumero)] : [])),
    ),
  });
  return { r, contas, codigosErp, salvas, categorias };
}

export async function conferirImportacaoNibo(texto: string, natureza: Natureza, entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const nada = { linhas: [], categorias: [], opcoes: [], contatosNovos: 0, centrosNovos: 0 };
  if (!valida(texto, natureza)) return { erro: "Planilha grande demais (até 2 MB).", ...nada };
  const [{ r, contas, codigosErp, salvas, categorias }, chart] = await Promise.all([conferir(texto, natureza, ctx.entidadeId), chartDe(ctx.entidadeId)]);
  if (r.erro) return { erro: r.erro, ...nada };
  const opcoes = contas
    .filter((c) => !recusaConta(c, natureza, codigosErp))
    .map((c) => ({ codigo: c.codigo, nome: c.nome }))
    .sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));
  const servem = new Set(opcoes.map((o) => o.codigo));
  const sugerir = (nome: string) => {
    const c = suggestChartCode(nome, natureza === "RECEBER" ? "R" : "P", chart);
    return c && servem.has(c) ? c : null;
  };
  const novas = r.linhas.flatMap((l) => l.dados ?? []);
  return {
    erro: null,
    linhas: r.linhas.map(({ n, status, descricao, motivo }) => ({ n, status, descricao, motivo })),
    categorias: r.categorias.map((c) => {
      const ligada = categorias.get(c.chave);
      const ok = !!ligada && "id" in ligada;
      return { ...c, planoCodigo: ok ? (salvas.get(c.chave) ?? null) : null, sugestao: ok ? null : sugerir(c.nome) };
    }),
    opcoes,
    contatosNovos: new Set(novas.flatMap((d) => (d.contato && "novo" in d.contato ? [chaveNovo(d.contato.novo)] : []))).size,
    centrosNovos: new Set(novas.flatMap((d) => d.rateio.flatMap((x) => (x.centro && "novo" in x.centro ? [chaveCategoria(x.centro.novo)] : [])))).size,
  };
}

/** Guarda a ligação categoria do Nibo → conta do plano desta empresa. */
export async function salvarCategoriasNibo(natureza: Natureza, ligacoes: { nome: string; planoCodigo: string }[], entidadeId?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if ((natureza !== "PAGAR" && natureza !== "RECEBER") || !Array.isArray(ligacoes) || !ligacoes.length || ligacoes.length > 500) return { ok: false, error: "Nada para salvar." };
  const [contas, erp] = await Promise.all([
    prisma.finPlanoConta.findMany({ where: { entidadeId: await planoDe(ctx.entidadeId) }, select: { codigo: true, grupoDre: true, aceitaLancamento: true, ativo: true } }),
    prisma.finMapeamentoConta.findMany({ where: { entidadeId: ctx.entidadeId, origem: "ERP" }, select: { planoCodigo: true } }),
  ]);
  const porCodigo = new Map(contas.map((c) => [c.codigo, c]));
  const codigosErp = erp.map((m) => m.planoCodigo);
  for (const l of ligacoes) {
    if (typeof l?.nome !== "string" || !chaveCategoria(l.nome)) return { ok: false, error: "Categoria inválida." };
    const c = porCodigo.get(l.planoCodigo);
    const erro = c ? recusaConta(c, natureza, codigosErp) : "Escolha uma conta do plano.";
    if (erro) return { ok: false, error: `${l.nome}: ${erro}` };
  }
  await prisma.$transaction(
    ligacoes.map((l) => {
      const chave = { entidadeId: ctx.entidadeId, origem: "NIBO", contaOrigemId: chaveLigacao(natureza, chaveCategoria(l.nome)) };
      const dados = { contaOrigemNome: l.nome.trim().slice(0, 200), planoCodigo: l.planoCodigo, updatedByUserId: ctx.userId };
      return prisma.finMapeamentoConta.upsert({ where: { entidadeId_origem_contaOrigemId: chave }, create: { ...chave, ...dados }, update: dados });
    }),
  );
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.mapping.save", entity: "FinMapeamentoConta", entityId: ctx.entidadeId, before: null, after: { origem: "NIBO", natureza, ligacoes } }).catch(() => {});
  return { ok: true };
}

/** Grava as contas pedidas (até 25 por chamada) que ainda estão "NOVO" na conferência de agora.
 * Antes, cria os contatos e centros de custo que faltam só para elas. */
export async function importarNibo(
  texto: string,
  natureza: Natureza,
  linhas: number[],
  entidadeId?: string,
): Promise<{ ok: true; criadas: number; aprovadas: number; falhas: { n: number; erro: string }[] } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  // A mesma recusa do salvarTitulo, antes de criar contato e centro.
  if (ctx.papel === "GESTOR" && ctx.escritorioId) return { ok: false, error: "As contas desta empresa são lançadas pelo escritório." };
  if (!valida(texto, natureza)) return { ok: false, error: "Planilha grande demais (até 2 MB)." };
  if (!Array.isArray(linhas) || linhas.length > MAX_LOTE) return { ok: false, error: "Pedido inválido." };
  const pedidas = new Set(linhas);
  const ler = async () => {
    const { r } = await conferir(texto, natureza, ctx.entidadeId);
    return { erro: r.erro, novas: r.linhas.flatMap((l) => (pedidas.has(l.n) && l.dados ? [{ n: l.n, d: l.dados }] : [])) };
  };
  let r = await ler();
  if (r.erro) return { ok: false, error: r.erro };

  const contatos = new Map(r.novas.flatMap(({ d }) => (d.contato && "novo" in d.contato ? [[chaveNovo(d.contato.novo), d.contato.novo] as const] : [])));
  const centros = new Map(r.novas.flatMap(({ d }) => d.rateio.flatMap((x) => (x.centro && "novo" in x.centro ? [[chaveCategoria(x.centro.novo), x.centro.novo] as const] : []))));
  if (contatos.size)
    await prisma.finContraparte.createMany({
      data: [...contatos.values()].map((c) => ({
        entidadeId: ctx.entidadeId,
        tipo: natureza === "PAGAR" ? "FORNECEDOR" : "CLIENTE",
        nome: c.nome,
        // CNPJ em claro; CPF só cifrado, como no cadastro manual.
        ...(c.documento?.tipo === "CNPJ" ? { documento: c.documento.valor } : c.documento ? { cpfCifrado: encryptToken(c.documento.valor), cpfFinal: c.documento.valor.slice(-2) } : {}),
      })),
      skipDuplicates: true,
    });
  if (centros.size) await prisma.finCentroCusto.createMany({ data: [...centros.values()].map((nome) => ({ entidadeId: ctx.entidadeId, nome, tipo: "SETOR" })) });
  if (contatos.size || centros.size) r = await ler(); // agora com os ids

  let criadas = 0;
  let aprovadas = 0;
  const falhas: { n: number; erro: string }[] = [];
  for (const { n, d } of r.novas) {
    if ((d.contato && "novo" in d.contato) || d.rateio.some((x) => x.centro && "novo" in x.centro)) {
      falhas.push({ n, erro: "Não deu para criar o contato ou o centro de custo: cadastre e importe de novo." });
      continue;
    }
    const s = await salvarTitulo(
      {
        natureza,
        descricao: d.descricao,
        contraparteId: d.contato && "id" in d.contato ? d.contato.id : null,
        documentoNumero: d.documentoNumero,
        dataEmissao: d.emissao,
        vencimento: d.vencimento,
        forma: null,
        linhaDigitavel: null,
        valorCentavos: d.valorCentavos,
        competenciaInicio: d.competencia,
        meses: 1,
        linhas: d.rateio.map((x) => ({ contaId: x.contaId, centroCustoId: x.centro && "id" in x.centro ? x.centro.id : null, bp: null, valor: x.valor })),
        nibo: origemNibo(natureza, d.id),
      },
      entidadeId,
    );
    if (!s.ok || !s.id) {
      falhas.push({ n, erro: s.ok ? "Conta não gravada." : s.error });
      continue;
    }
    criadas++;
    if (natureza === "RECEBER") continue;
    const e = await acaoTitulo(s.id, "enviar_aprovacao", {}, entidadeId);
    if (!e.ok) falhas.push({ n, erro: `Lançada em rascunho, sem enviar para aprovação: ${e.error}` });
    else if (e.etapa === "APROVADO") aprovadas++;
  }
  if (criadas || contatos.size || centros.size) {
    await recordAudit({
      clinicId: ctx.clinicId,
      userId: ctx.userId,
      action: "fin.titulo.importar",
      entity: "FinTitulo",
      entityId: ctx.entidadeId,
      before: null,
      after: { origem: "NIBO", natureza, criadas, aprovadas, falhas: falhas.length, contatosNovos: contatos.size, centrosNovos: centros.size },
    }).catch(() => {});
    revalidatePath("/clinic/financeiro", "layout");
    revalidatePath("/bpo", "layout");
  }
  return { ok: true, criadas, aprovadas, falhas };
}
