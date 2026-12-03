"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { getSupabaseServerClient, WHATSAPP_MEDIA_BUCKET } from "@/lib/supabase-server";
import { tipoPorArquivo } from "@/lib/fin/caixa";
import { regraBate, validarRegra } from "@/lib/fin/regras-conciliacao";
import { podeMexerNoBloqueio, validarBloqueio, validarLiberacao } from "@/lib/fin/bloqueio";
import { baixarNaTx, conciliarNaTx, erroDe, isMissingTable, pode, Recusa, regrasDaEntidade, semColuna, ymd, type Ctx, type Tx } from "@/lib/fin/conciliacao-nucleo";
import { planoDe } from "@/lib/fin/plano-entidade";

/** Conciliação B4b (ARQUITETURA_BPO_FINANCEIRO.md §6.4): regras SE/ENTÃO, despesa lançada pela
 * linha do extrato, bloquear saldo da conta e comprovante anexado ao pagamento. */

type Res = { ok: true } | { ok: false; error: string };
const SEM_MIGRATION = "Disponível depois que a atualização do banco do financeiro (B4b) for aplicada.";
const hojeBahia = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const limpar = (s: unknown, max: number) => (typeof s === "string" ? s.trim().slice(0, max) : "");
const SHA = /^[0-9a-f]{64}$/;
const REGRA_CONFIANCA = 9000;

function revalidar() {
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/bpo", "layout");
}

function falha(e: unknown): { ok: false; error: string } {
  if (isMissingTable(e) || semColuna(e)) return { ok: false, error: SEM_MIGRATION };
  return { ok: false, error: erroDe(e) };
}

function conciliador(ctx: Ctx) {
  const p = pode(ctx, "PAGO", "conciliar");
  if (!p.ok) throw new Recusa(p.erro);
}

// ───────────── Regras: cadastro ─────────────

/** Cria ou corrige uma regra. Nova entra no fim da fila (ordem). */
export async function salvarRegra(input: Record<string, unknown>, id?: string | null, entidadeId?: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.conciliar");
  try {
    conciliador(ctx);
    const v = validarRegra(input);
    if (!v.ok) return { ok: false, error: v.erro };
    const r = v.regra;
    if (r.contaBancariaId && !(await prisma.finContaBancaria.findFirst({ where: { id: r.contaBancariaId, entidadeId: ctx.entidadeId }, select: { id: true } })))
      return { ok: false, error: "Conta bancária não encontrada." };
    if (r.despesa) {
      const [conta, centro, forn] = await Promise.all([
        prisma.finPlanoConta.findFirst({ where: { id: r.despesa.contaId, aceitaLancamento: true, ativo: true, entidadeId: await planoDe(ctx.entidadeId) }, select: { id: true } }),
        r.despesa.centroCustoId ? prisma.finCentroCusto.findFirst({ where: { id: r.despesa.centroCustoId, entidadeId: ctx.entidadeId }, select: { id: true } }) : true,
        r.despesa.contraparteId ? prisma.finContraparte.findFirst({ where: { id: r.despesa.contraparteId, entidadeId: ctx.entidadeId }, select: { id: true } }) : true,
      ]);
      if (!conta) return { ok: false, error: "Escolha uma conta do plano que aceita lançamento." };
      if (!centro) return { ok: false, error: "Centro de custo inválido." };
      if (!forn) return { ok: false, error: "Fornecedor não encontrado." };
    }
    const dados = {
      nome: r.nome,
      contaBancariaId: r.contaBancariaId,
      sentido: r.sentido,
      juncao: r.juncao,
      condicoes: r.condicoes,
      acao: r.acao,
      despesaContaId: r.despesa?.contaId ?? null,
      despesaCentroCustoId: r.despesa?.centroCustoId ?? null,
      despesaContraparteId: r.despesa?.contraparteId ?? null,
      despesaDescricao: r.despesa?.descricao ?? null,
    };
    let regraId: string;
    if (id) {
      const u = await prisma.finRegraConciliacao.updateMany({ where: { id, entidadeId: ctx.entidadeId }, data: dados });
      if (!u.count) return { ok: false, error: "Regra não encontrada." };
      regraId = id;
    } else {
      const ultima = await prisma.finRegraConciliacao.findFirst({ where: { entidadeId: ctx.entidadeId }, orderBy: { ordem: "desc" }, select: { ordem: true } });
      const c = await prisma.finRegraConciliacao.create({ data: { ...dados, entidadeId: ctx.entidadeId, ordem: (ultima?.ordem ?? 0) + 1, criadoPor: ctx.userId }, select: { id: true } });
      regraId = c.id;
    }
    await prisma.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "CONCILIACAO", alvoId: regraId, evento: id ? "regra_editar" : "regra_criar", papel: ctx.papel, userId: ctx.userId, motivo: r.nome } });
    revalidar();
    return { ok: true, id: regraId };
  } catch (e) {
    return falha(e);
  }
}

/** Liga/desliga, sobe/desce na fila ou apaga a regra. */
export async function mexerNaRegra(id: string, acao: "ligar" | "desligar" | "subir" | "descer" | "apagar", entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.conciliar");
  try {
    conciliador(ctx);
    const r = await prisma.finRegraConciliacao.findFirst({ where: { id, entidadeId: ctx.entidadeId }, select: { id: true, ordem: true, nome: true } });
    if (!r) return { ok: false, error: "Regra não encontrada." };
    if (acao === "ligar" || acao === "desligar") await prisma.finRegraConciliacao.update({ where: { id }, data: { ativa: acao === "ligar" } });
    else if (acao === "apagar") await prisma.finRegraConciliacao.delete({ where: { id } });
    else if (acao === "subir" || acao === "descer") {
      await prisma.$transaction(async (tx) => {
        const todas = await tx.finRegraConciliacao.findMany({ where: { entidadeId: ctx.entidadeId }, orderBy: [{ ordem: "asc" }, { createdAt: "asc" }], select: { id: true } });
        const i = todas.findIndex((x) => x.id === id);
        const j = acao === "subir" ? i - 1 : i + 1;
        if (i < 0 || j < 0 || j >= todas.length) return;
        [todas[i], todas[j]] = [todas[j], todas[i]];
        for (let k = 0; k < todas.length; k++) await tx.finRegraConciliacao.update({ where: { id: todas[k].id }, data: { ordem: k + 1 } });
      });
    } else return { ok: false, error: "Ação inválida." };
    if (acao !== "subir" && acao !== "descer")
      await prisma.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "CONCILIACAO", alvoId: id, evento: `regra_${acao}`, papel: ctx.papel, userId: ctx.userId, motivo: r.nome } });
    revalidar();
    return { ok: true };
  } catch (e) {
    return falha(e);
  }
}

// ───────────── Executar: despesa, tarifa, ignorar ─────────────

type Despesa = { contaId: string; centroCustoId?: string | null; contraparteId?: string | null; descricao: string };

/** A linha do banco vira uma conta a pagar já aprovada (o dinheiro já saiu), paga e conciliada. */
async function despesaNaTx(tx: Tx, ctx: Ctx, linhaId: string, d: Despesa, regra: { id: string; nome: string } | null) {
  const linha = await tx.finExtratoLinha.findFirst({ where: { id: linhaId, entidadeId: ctx.entidadeId }, select: { id: true, status: true, data: true, valorCentavos: true, contaBancariaId: true, descricao: true } });
  if (!linha) throw new Recusa("Linha do extrato não encontrada.");
  if (linha.status === "CONCILIADA" || linha.status === "IGNORADA") throw new Recusa("Esta linha já foi tratada.");
  if (linha.valorCentavos >= BigInt(0)) throw new Recusa("Despesa é saída: esta linha é uma entrada.");
  const descricao = limpar(d.descricao, 200) || linha.descricao || "Despesa";
  const [conta, centro, forn] = await Promise.all([
    tx.finPlanoConta.findFirst({ where: { id: d.contaId, aceitaLancamento: true, ativo: true, entidadeId: await planoDe(ctx.entidadeId) }, select: { id: true } }),
    d.centroCustoId ? tx.finCentroCusto.findFirst({ where: { id: d.centroCustoId, entidadeId: ctx.entidadeId }, select: { id: true } }) : true,
    d.contraparteId ? tx.finContraparte.findFirst({ where: { id: d.contraparteId, entidadeId: ctx.entidadeId }, select: { id: true } }) : true,
  ]);
  if (!conta) throw new Recusa("Escolha a conta do plano da despesa.");
  if (!centro) throw new Recusa("Centro de custo inválido.");
  if (!forn) throw new Recusa("Fornecedor não encontrado.");

  const valor = -linha.valorCentavos;
  const dia = ymd(linha.data);
  const competencia = new Date(`${dia.slice(0, 7)}-01T00:00:00Z`);
  const agora = new Date();
  const t = await tx.finTitulo.create({
    data: {
      entidadeId: ctx.entidadeId,
      natureza: "PAGAR",
      descricao,
      contraparteId: d.contraparteId || null,
      dataEmissao: linha.data,
      dataCompetencia: competencia,
      apropriacaoMeses: 1,
      valorCentavos: valor,
      etapa: "APROVADO",
      aprovadoPor: ctx.userId,
      aprovadoEm: agora,
      criadoPor: ctx.userId,
    },
    select: { id: true },
  });
  const rateio = await tx.finTituloRateio.create({ data: { tituloId: t.id, contaId: conta.id, centroCustoId: d.centroCustoId || null, percentualBp: 10000, valorCentavos: valor, ordem: 0 }, select: { id: true } });
  await tx.finTituloApropriacao.create({ data: { entidadeId: ctx.entidadeId, rateioId: rateio.id, competencia, valorCentavos: valor } });
  const parcela = await tx.finParcela.create({ data: { tituloId: t.id, numero: 1, vencimento: linha.data, valorCentavos: valor }, select: { id: true } });
  await tx.finEvento.create({
    data: {
      entidadeId: ctx.entidadeId,
      alvo: "TITULO",
      alvoId: t.id,
      evento: "criar",
      para: "APROVADO",
      papel: ctx.papel,
      userId: ctx.userId,
      motivo: regra ? `Lançada pela regra “${regra.nome}” a partir do extrato (já paga no banco)` : "Lançada pela linha do extrato (já paga no banco)",
    },
  });
  const b = await baixarNaTx(tx, ctx, { parcelaId: parcela.id, contaBancariaId: linha.contaBancariaId, data: dia, pago: Number(valor), desconto: 0, juros: 0, multa: 0, origem: "EXTRATO", origemId: linha.id, descricao });
  await conciliarNaTx(tx, ctx, linha.id, b.movimentoId, regra ? "REGRA" : "MANUAL", regra ? REGRA_CONFIANCA : null);
  if (regra) await tx.finExtratoLinha.update({ where: { id: linha.id }, data: { regraId: regra.id } });
  return t.id;
}

async function tarifaNaTx(tx: Tx, ctx: Ctx, linhaId: string, regra: { id: string; nome: string }) {
  const linha = await tx.finExtratoLinha.findFirst({ where: { id: linhaId, entidadeId: ctx.entidadeId }, select: { id: true, status: true, data: true, valorCentavos: true, contaBancariaId: true, descricao: true } });
  if (!linha) throw new Recusa("Linha do extrato não encontrada.");
  if (linha.status === "CONCILIADA" || linha.status === "IGNORADA") throw new Recusa("Esta linha já foi tratada.");
  if (linha.valorCentavos >= BigInt(0)) throw new Recusa("Tarifa é saída: esta linha é uma entrada.");
  const mov = await tx.finMovimento.create({
    data: { entidadeId: ctx.entidadeId, contaBancariaId: linha.contaBancariaId, dataCaixa: linha.data, tipo: "TARIFA", valorCentavos: linha.valorCentavos, descricao: linha.descricao || "Tarifa bancária", origem: "EXTRATO", origemId: linha.id, criadoPor: ctx.userId },
    select: { id: true },
  });
  await conciliarNaTx(tx, ctx, linha.id, mov.id, "REGRA", REGRA_CONFIANCA);
  await tx.finExtratoLinha.update({ where: { id: linha.id }, data: { regraId: regra.id } });
}

/** "Despesa…" na linha: lança a despesa e, se pedido, cria a regra para as próximas. */
export async function lancarDespesaDaLinha(
  linhaId: string,
  despesa: Despesa,
  criarRegra: { nome: string; texto: string } | null,
  entidadeId?: string,
): Promise<{ ok: true; regraCriada: boolean; aviso?: string } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.conciliar");
  try {
    conciliador(ctx);
    const tituloId = await prisma.$transaction((tx) => despesaNaTx(tx, ctx, String(linhaId), despesa, null));
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.conciliar.despesa", entity: "FinTitulo", entityId: tituloId, before: null, after: { linhaId, contaId: despesa.contaId } }).catch(() => {});
    let regraCriada = false;
    let aviso: string | undefined;
    if (criarRegra) {
      const r = await salvarRegra(
        {
          nome: criarRegra.nome,
          sentido: "SAIDA",
          juncao: "TODAS",
          contaBancariaId: null,
          condicoes: [{ campo: "DESCRICAO", operador: "CONTEM", texto: criarRegra.texto }],
          acao: "DESPESA",
          despesa,
        },
        null,
        entidadeId,
      );
      regraCriada = r.ok;
      if (!r.ok) aviso = `Despesa lançada, mas a regra não foi criada: ${r.error}`;
    }
    revalidar();
    return { ok: true, regraCriada, aviso };
  } catch (e) {
    return falha(e);
  }
}

/** Confirma o que as regras sugeriram (uma linha ou o lote das fortes). A regra é conferida de
 * novo aqui: se não bate mais com a linha, nada acontece. */
export async function executarRegras(itens: { linhaId: string; regraId: string }[], entidadeId?: string): Promise<{ ok: true; feitos: number; erros: string[] } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.conciliar");
  try {
    conciliador(ctx);
  } catch (e) {
    return falha(e);
  }
  if (!Array.isArray(itens) || !itens.length || itens.length > 300) return { ok: false, error: "Nada para confirmar." };
  let regras: Awaited<ReturnType<typeof regrasDaEntidade>>;
  try {
    regras = await regrasDaEntidade(prisma, ctx.entidadeId);
  } catch (e) {
    return falha(e);
  }
  const porId = new Map(regras.map((r) => [r.id, r]));
  let feitos = 0;
  const erros: string[] = [];
  for (const it of itens) {
    const r = porId.get(String(it.regraId));
    if (!r) {
      erros.push("Regra não encontrada.");
      continue;
    }
    try {
      await prisma.$transaction(async (tx) => {
        const l = await tx.finExtratoLinha.findFirst({ where: { id: String(it.linhaId), entidadeId: ctx.entidadeId }, select: { id: true, contaBancariaId: true, valorCentavos: true, descricao: true, documento: true } });
        if (!l) throw new Recusa("Linha do extrato não encontrada.");
        if (!regraBate(r, { ...l, valorCentavos: Number(l.valorCentavos) })) throw new Recusa(`A regra “${r.nome}” não vale mais para esta linha.`);
        if (r.acao === "DESPESA" && r.despesa) await despesaNaTx(tx, ctx, l.id, r.despesa, r);
        else if (r.acao === "TARIFA") await tarifaNaTx(tx, ctx, l.id, r);
        else if (r.acao === "IGNORAR") {
          const u = await tx.finExtratoLinha.updateMany({ where: { id: l.id, status: { in: ["PENDENTE", "SUGERIDA"] } }, data: { status: "IGNORADA", ignoradaMotivo: `Regra: ${r.nome}`, regraId: r.id } });
          if (!u.count) throw new Recusa("Esta linha já foi tratada.");
          await tx.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "CONCILIACAO", alvoId: l.id, evento: "ignorar", papel: ctx.papel, userId: ctx.userId, motivo: `Regra: ${r.nome}` } });
        } else throw new Recusa("Regra sem ação.");
      });
      feitos++;
    } catch (e) {
      const f = falha(e);
      if (f.error === SEM_MIGRATION) return f;
      erros.push(f.error);
    }
  }
  if (feitos) {
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.conciliar.regras", entity: "FinExtratoLinha", entityId: String(itens[0].linhaId), before: null, after: { feitos, erros: erros.length } }).catch(() => {});
    revalidar();
  }
  return { ok: true, feitos, erros };
}

// ───────────── Bloquear saldo ─────────────

export async function bloquearSaldo(contaBancariaId: string, ate: string, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.conciliar");
  const semEscritorio = !ctx.escritorioId;
  if (!podeMexerNoBloqueio(ctx.papel, "bloquear", semEscritorio)) return { ok: false, error: "Seu papel não bloqueia saldo." };
  try {
    const c = await prisma.finContaBancaria.findFirst({ where: { id: contaBancariaId, entidadeId: ctx.entidadeId }, select: { id: true, apelido: true, bloqueadoAte: true, saldoInicialData: true } });
    if (!c) return { ok: false, error: "Conta bancária não encontrada." };
    const v = validarBloqueio({ ate, conta: { bloqueadoAte: c.bloqueadoAte ? ymd(c.bloqueadoAte) : null, saldoInicialData: ymd(c.saldoInicialData) }, hoje: hojeBahia() });
    if (!v.ok) return { ok: false, error: v.erro };
    if (v.recuo && !podeMexerNoBloqueio(ctx.papel, "liberar", semEscritorio)) return { ok: false, error: "Voltar o bloqueio para trás é com o sócio do escritório." };
    // Bloquear fecha qualquer liberação aberta.
    await prisma.finContaBancaria.update({ where: { id: c.id }, data: { bloqueadoAte: new Date(`${ate}T00:00:00Z`), bloqueadoPor: ctx.userId, liberadoAte: null, liberadoMotivo: null, liberadoPor: null } });
    const de = c.bloqueadoAte ? ymd(c.bloqueadoAte) : null;
    await prisma.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "CONCILIACAO", alvoId: c.id, evento: "bloquear_saldo", de, para: ate, papel: ctx.papel, userId: ctx.userId, motivo: c.apelido } });
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.saldo.bloquear", entity: "FinContaBancaria", entityId: c.id, before: { bloqueadoAte: de }, after: { bloqueadoAte: ate } }).catch(() => {});
    revalidar();
    return { ok: true };
  } catch (e) {
    return falha(e);
  }
}

/** Libera por algumas horas (com motivo), tira o bloqueio de vez ou encerra a liberação. */
export async function liberarSaldo(contaBancariaId: string, modo: { horas: number; motivo: string } | "desbloquear" | "encerrar", entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.conciliar");
  const semEscritorio = !ctx.escritorioId;
  const encerrar = modo === "encerrar";
  if (!encerrar && !podeMexerNoBloqueio(ctx.papel, "liberar", semEscritorio)) return { ok: false, error: "Liberar o saldo é com o sócio do escritório." };
  if (encerrar && !podeMexerNoBloqueio(ctx.papel, "bloquear", semEscritorio)) return { ok: false, error: "Seu papel não mexe no bloqueio." };
  try {
    const c = await prisma.finContaBancaria.findFirst({ where: { id: contaBancariaId, entidadeId: ctx.entidadeId }, select: { id: true, apelido: true, bloqueadoAte: true } });
    if (!c) return { ok: false, error: "Conta bancária não encontrada." };
    if (!c.bloqueadoAte) return { ok: false, error: "A conta não está bloqueada." };
    const ate = ymd(c.bloqueadoAte);
    if (modo === "desbloquear") {
      await prisma.finContaBancaria.update({ where: { id: c.id }, data: { bloqueadoAte: null, bloqueadoPor: null, liberadoAte: null, liberadoMotivo: null, liberadoPor: null } });
      await prisma.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "CONCILIACAO", alvoId: c.id, evento: "desbloquear_saldo", de: ate, papel: ctx.papel, userId: ctx.userId, motivo: c.apelido } });
    } else if (modo === "encerrar") {
      await prisma.finContaBancaria.update({ where: { id: c.id }, data: { liberadoAte: null, liberadoMotivo: null, liberadoPor: null } });
      await prisma.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "CONCILIACAO", alvoId: c.id, evento: "encerrar_liberacao", para: ate, papel: ctx.papel, userId: ctx.userId, motivo: c.apelido } });
    } else {
      const v = validarLiberacao({ horas: modo.horas, motivo: modo.motivo, agora: new Date() });
      if (!v.ok) return { ok: false, error: v.erro };
      await prisma.finContaBancaria.update({ where: { id: c.id }, data: { liberadoAte: v.ate, liberadoMotivo: v.motivo, liberadoPor: ctx.userId } });
      await prisma.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "CONCILIACAO", alvoId: c.id, evento: "liberar_saldo", para: v.ate.toISOString(), papel: ctx.papel, userId: ctx.userId, motivo: v.motivo } });
    }
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: `fin.saldo.${typeof modo === "string" ? modo : "liberar"}`, entity: "FinContaBancaria", entityId: c.id, before: { bloqueadoAte: ate }, after: typeof modo === "string" ? null : { horas: modo.horas, motivo: modo.motivo } }).catch(() => {});
    revalidar();
    return { ok: true };
  } catch (e) {
    return falha(e);
  }
}

// ───────────── Comprovante do pagamento ─────────────

type Arquivo = { nome: string; tipo: string; tamanho: number; sha256: string };
const PAPEIS_ANEXAM = new Set(["SOCIO", "ANALISTA", "GESTOR"]);

async function movimentoParaComprovante(ctx: Ctx, movimentoId: string) {
  const m = await prisma.finMovimento.findFirst({
    where: { id: movimentoId, entidadeId: ctx.entidadeId, tipo: { in: ["BAIXA", "TARIFA", "AJUSTE"] } },
    select: { id: true, comprovanteDocumentoId: true, parcela: { select: { tituloId: true } } },
  });
  if (!m) throw new Recusa("Pagamento não encontrado.");
  return m;
}

async function vincular(ctx: Ctx, movimentoId: string, documentoId: string) {
  await prisma.finMovimento.update({ where: { id: movimentoId }, data: { comprovanteDocumentoId: documentoId } });
  await prisma.finEvento.create({ data: { entidadeId: ctx.entidadeId, alvo: "DOCUMENTO", alvoId: documentoId, evento: "anexar_comprovante", papel: ctx.papel, userId: ctx.userId, motivo: movimentoId } });
  revalidar();
}

/** 1º passo: confere o arquivo. Se o mesmo arquivo já está no financeiro, só vincula. */
export async function iniciarComprovante(
  movimentoId: string,
  a: Arquivo,
  entidadeId?: string,
): Promise<{ ok: true; vinculado: true } | { ok: true; vinculado: false; path: string; token: string } | { ok: false; error: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if (!PAPEIS_ANEXAM.has(ctx.papel)) return { ok: false, error: "Seu papel não anexa comprovantes." };
  try {
    await movimentoParaComprovante(ctx, movimentoId);
    const t = tipoPorArquivo({ name: a.nome, type: a.tipo, size: a.tamanho });
    if (!t.ok) return { ok: false, error: t.erro };
    if (t.formato === "XML") return { ok: false, error: "Comprovante é foto ou PDF." };
    if (!SHA.test(a.sha256)) return { ok: false, error: "Arquivo inválido." };
    const ja = await prisma.finDocumento.findUnique({ where: { entidadeId_sha256: { entidadeId: ctx.entidadeId, sha256: a.sha256 } }, select: { id: true } });
    if (ja) {
      await vincular(ctx, movimentoId, ja.id);
      return { ok: true, vinculado: true };
    }
    const supabase = getSupabaseServerClient();
    if (!supabase) return { ok: false, error: "Armazenamento não configurado." };
    const ext = t.formato === "PDF" ? "pdf" : (a.tipo.split("/")[1] ?? "jpg").replace("jpeg", "jpg");
    const path = `fin/${ctx.entidadeId}/comprovante-${a.sha256.slice(0, 16)}-${Date.now()}.${ext}`;
    const { data, error } = await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return { ok: false, error: "Não deu para preparar o envio. Tente de novo." };
    return { ok: true, vinculado: false, path, token: data.token };
  } catch (e) {
    return falha(e);
  }
}

/** 2º passo: confere tamanho e hash do que chegou, registra o documento e vincula ao pagamento. */
export async function concluirComprovante(movimentoId: string, a: Arquivo & { path: string }, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if (!PAPEIS_ANEXAM.has(ctx.papel)) return { ok: false, error: "Seu papel não anexa comprovantes." };
  if (!a.path.startsWith(`fin/${ctx.entidadeId}/`) || a.path.includes("..")) return { ok: false, error: "Arquivo inválido." };
  const supabase = getSupabaseServerClient();
  if (!supabase) return { ok: false, error: "Armazenamento não configurado." };
  try {
    const m = await movimentoParaComprovante(ctx, movimentoId);
    const t = tipoPorArquivo({ name: a.nome, type: a.tipo, size: a.tamanho });
    if (!t.ok || t.formato === "XML") return { ok: false, error: "Comprovante é foto ou PDF." };
    const { data: blob, error } = await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).download(a.path);
    if (error || !blob) return { ok: false, error: "O arquivo não chegou. Envie de novo." };
    const buffer = Buffer.from(await blob.arrayBuffer());
    const sha = createHash("sha256").update(buffer).digest("hex");
    if (sha !== a.sha256 || buffer.length !== a.tamanho) {
      await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).remove([a.path]).catch(() => {});
      return { ok: false, error: "O arquivo chegou diferente do enviado. Envie de novo." };
    }
    const d = await prisma.finDocumento.create({
      data: {
        entidadeId: ctx.entidadeId,
        canal: "UPLOAD",
        tipo: "COMPROVANTE",
        formato: t.formato,
        nomeArquivo: a.nome.slice(0, 120) || "comprovante",
        mime: a.tipo || "application/octet-stream",
        tamanhoBytes: buffer.length,
        storagePath: a.path,
        sha256: sha,
        enviadoPorUserId: ctx.userId,
        status: "CLASSIFICADO",
        tituloId: m.parcela?.tituloId ?? null,
      },
      select: { id: true },
    });
    await vincular(ctx, movimentoId, d.id);
    return { ok: true };
  } catch (e) {
    return falha(e);
  }
}
