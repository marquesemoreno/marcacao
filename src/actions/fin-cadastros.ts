"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { encryptToken } from "@/lib/token-crypto";
import { podeCadastrar } from "@/lib/fin/trava-gestao";
import { NAO_COBRA, podeCobrar } from "@/lib/fin/cobranca";
import { lerChavePix } from "@/lib/fin/pix";
import { consumeSecondFactor } from "@/lib/second-factor";
import {
  arvoreCentros,
  erroCentro,
  erroContaBancaria,
  extrasDaConta,
  type ExtrasContaInput,
  lerDocumento,
  lerRegime,
  padraoDoContato,
  papeisDoPlano,
  ehFormaPagamento,
  TIPOS_CONTRAPARTE,
  type Centro,
  type TipoCentro,
} from "@/lib/fin/cadastros";
import { planoDe } from "@/lib/fin/plano-entidade";
import { compararCodigo } from "@/lib/fin/plano-contas";

/** Cadastros do financeiro (B1): centros de custo, contas bancárias, contrapartes, filiais e os
 * papéis do plano. Gravam por entidade: a da clínica do login, ou o cliente/filial do BPO. */

type Res = { ok: true; id?: string } | { ok: false; error: string };
const isMissingTable = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";
const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
/** Erros dos triggers do banco (ciclo, pai de outra empresa) chegam como texto do Postgres. */
const msgBanco = (e: unknown) => {
  const m = e instanceof Error ? e.message : "";
  if (/dentro dele mesmo/.test(m)) return "Um centro de custo não pode ficar dentro dele mesmo.";
  if (/outra empresa/.test(m)) return "O centro pai é de outra empresa.";
  return null;
};
const limpar = (s: unknown, max: number) => (typeof s === "string" ? s.trim().slice(0, max) : "");
const opcional = (s: unknown, max: number) => limpar(s, max) || null;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

function revalidar() {
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/bpo", "layout");
}

export type CadastrosData = Awaited<ReturnType<typeof getCadastros>>;

/** Tudo o que a aba Cadastros mostra. */
export async function getCadastros(entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  try {
    const [entidade, centros, contas, contrapartes, plano] = await Promise.all([
      prisma.finEntidade.findUniqueOrThrow({
        where: { id: ctx.entidadeId },
        select: {
          id: true,
          nome: true,
          documento: true,
          regimeTributario: true,
          pixChave: true,
          pixNome: true,
          grupo: { select: { id: true, nome: true } },
          filiais: { where: { ativo: true }, select: { id: true, nome: true, documento: true }, orderBy: { nome: "asc" } },
        },
      }),
      prisma.finCentroCusto.findMany({ where: { entidadeId: ctx.entidadeId }, select: { id: true, entidadeId: true, paiId: true, nome: true, tipo: true, ativo: true, documento: true } }),
      prisma.finContaBancaria.findMany({
        // A conta de espera ("Banco a identificar") é do sistema: aparece só na Conciliação.
        where: { entidadeId: ctx.entidadeId, tipo: { not: "ESPERA" } },
        orderBy: [{ ativo: "desc" }, { apelido: "asc" }],
        select: {
          id: true,
          tipo: true,
          apelido: true,
          bancoCodigo: true,
          agencia: true,
          conta: true,
          saldoInicialCentavos: true,
          saldoInicialData: true,
          ativo: true,
          chequeEspecialLimiteCentavos: true,
          chequeEspecialTaxaBp: true,
          cartaoFechamentoDia: true,
          cartaoVencimentoDia: true,
          cartaoContaPagamentoId: true,
        },
      }),
      prisma.finContraparte.findMany({
        where: { entidadeId: ctx.entidadeId },
        orderBy: [{ ativo: "desc" }, { nome: "asc" }],
        take: 1000,
        select: { id: true, tipo: true, nome: true, documento: true, cpfFinal: true, registroAns: true, prazoRecebimentoDias: true, email: true, telefone: true, ativo: true, contaPadraoId: true, centroPadraoId: true, formaPadrao: true },
      }),
      prisma.finPlanoConta.findMany({ where: { entidadeId: await planoDe(ctx.entidadeId) }, select: { id: true, entidadeId: true, codigo: true, nome: true, papelSistema: true, aceitaLancamento: true, ativo: true } }),
    ]);
    // Padrões do contato (1f): contas que aceitam lançamento e centros ativos; fora disso, "precisa ajuste".
    const contasLancamento = plano.filter((c) => c.aceitaLancamento && c.ativo).sort((a, b) => compararCodigo(a.codigo, b.codigo));
    const arvore = arvoreCentros(centros.map((c) => ({ ...c, tipo: c.tipo as TipoCentro })));
    const contasAtivas = new Set(contasLancamento.map((c) => c.id));
    const centrosAtivos = new Set(arvore.filter((c) => c.ativo).map((c) => c.id));
    return {
      ok: true as const,
      viaBpo: ctx.viaBpo,
      podeEditarRegime: await podeCadastrar(ctx),
      podeEditarPix: podeCobrar(ctx),
      entidade,
      centros: arvore.map((n) => ({ ...n, documento: centros.find((c) => c.id === n.id)?.documento ?? null })),
      contas: contas.map((c) => ({
        id: c.id,
        tipo: c.tipo,
        apelido: c.apelido,
        bancoCodigo: c.bancoCodigo,
        agencia: c.agencia,
        conta: c.conta,
        saldoInicialCentavos: Number(c.saldoInicialCentavos),
        saldoInicialData: ymd(c.saldoInicialData),
        ativo: c.ativo,
        chequeEspecialLimiteCentavos: c.chequeEspecialLimiteCentavos == null ? null : Number(c.chequeEspecialLimiteCentavos),
        chequeEspecialTaxaBp: c.chequeEspecialTaxaBp,
        cartaoFechamentoDia: c.cartaoFechamentoDia,
        cartaoVencimentoDia: c.cartaoVencimentoDia,
        cartaoContaPagamentoId: c.cartaoContaPagamentoId,
      })),
      contrapartes: contrapartes.map((c) => ({ ...c, padraoQuebrado: padraoDoContato(c, contasAtivas, centrosAtivos).quebrado })),
      contasLancamento: contasLancamento.map((c) => ({ id: c.id, rotulo: `${c.codigo} · ${c.nome}` })),
      papeis: papeisDoPlano(plano),
      planoProprio: plano.some((p) => p.entidadeId !== null),
    };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, reason: "migration" as const };
    throw e;
  }
}

// ───────────── Regime tributário ─────────────

/** Regime da empresa (DRE, conferência de notas). Mesma regra do Balanço: BPO sempre; gestão
 * da clínica se o escritório não travou. */
export async function saveRegimeTributario(valor: string | null, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!(await podeCadastrar(ctx))) return { ok: false, error: "O escritório do BPO cuida deste cadastro para a sua clínica." };
  const r = lerRegime(valor);
  if (!r.ok) return { ok: false, error: "Regime inválido." };
  const antes = await prisma.finEntidade.findUniqueOrThrow({ where: { id: ctx.entidadeId }, select: { regimeTributario: true } });
  await prisma.finEntidade.update({ where: { id: ctx.entidadeId }, data: { regimeTributario: r.regime } });
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.regime.update", entity: "FinEntidade", entityId: ctx.entidadeId, before: antes, after: { regimeTributario: r.regime } }).catch(() => {});
  revalidar();
  return { ok: true };
}

// ───────────── Chave Pix ─────────────

/** Para onde vai o dinheiro das cobranças: só quem cobra troca, com o código do app de verificação,
 * e a troca fica na auditoria. Chave vazia remove. */
export async function saveChavePix(input: { chave: string; nome: string }, codigo2fa?: string, entidadeId?: string): Promise<{ ok: true } | { ok: false; error: string; precisa2fa?: boolean }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if (!podeCobrar(ctx)) return { ok: false, error: NAO_COBRA };
  const texto = limpar(input.chave, 200);
  const lida = texto ? lerChavePix(texto) : null;
  if (lida && !lida.ok) return lida;

  const user = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { id: true, totpSecret: true, totpEnabledAt: true, totpLastStep: true, totpRecoveryCodes: true } });
  if (!user?.totpEnabledAt || !user.totpSecret) return { ok: false, error: "Trocar a chave Pix pede a verificação em duas etapas: ative em Minha conta." };
  if (!codigo2fa) return { ok: false, error: "Digite o código do app de verificação.", precisa2fa: true };
  if (!(await consumeSecondFactor(user, codigo2fa.replace(/\s/g, "")))) return { ok: false, error: "Código de verificação inválido.", precisa2fa: true };

  const depois = { pixChave: lida?.chave ?? null, pixNome: lida ? opcional(input.nome, 25) : null };
  const antes = await prisma.finEntidade.findUniqueOrThrow({ where: { id: ctx.entidadeId }, select: { pixChave: true, pixNome: true } });
  await prisma.finEntidade.update({ where: { id: ctx.entidadeId }, data: depois });
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.pix.update", entity: "FinEntidade", entityId: ctx.entidadeId, before: antes, after: depois }).catch(() => {});
  revalidar();
  return { ok: true };
}

// ───────────── Centros de custo ─────────────

export async function saveCentroCusto(input: { id?: string; paiId: string | null; nome: string; tipo: string; documento?: string | null }, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const existentes = (await prisma.finCentroCusto.findMany({ where: { entidadeId: ctx.entidadeId }, select: { id: true, entidadeId: true, paiId: true, nome: true, tipo: true, ativo: true } })) as Centro[];
  if (input.id && !existentes.some((c) => c.id === input.id)) return { ok: false, error: "Centro de custo não encontrado." };
  const novo = { id: input.id, entidadeId: ctx.entidadeId, paiId: input.paiId || null, nome: limpar(input.nome, 200), tipo: input.tipo as TipoCentro };
  const erro = erroCentro(novo, existentes);
  if (erro) return { ok: false, error: erro };
  let documento: string | null = null;
  if (input.documento?.trim()) {
    const d = lerDocumento(input.documento);
    if (!d || d.tipo !== "CNPJ") return { ok: false, error: "CNPJ da filial inválido." };
    documento = d.valor;
  }
  try {
    const dados = { paiId: novo.paiId, nome: novo.nome, tipo: novo.tipo, documento };
    const r = input.id
      ? await prisma.finCentroCusto.update({ where: { id: input.id }, data: dados, select: { id: true } })
      : await prisma.finCentroCusto.create({ data: { entidadeId: ctx.entidadeId, ...dados }, select: { id: true } });
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: input.id ? "fin.centro.update" : "fin.centro.create", entity: "FinCentroCusto", entityId: r.id, before: null, after: dados }).catch(() => {});
    revalidar();
    return { ok: true, id: r.id };
  } catch (e) {
    if (isUnique(e)) return { ok: false, error: `Já existe "${novo.nome}" neste nível.` };
    const m = msgBanco(e);
    if (m) return { ok: false, error: m };
    throw e;
  }
}

/** Centros não são apagados (lançamentos antigos apontam para eles): ficam inativos. */
export async function setCentroAtivo(id: string, ativo: boolean, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const r = await prisma.finCentroCusto.updateMany({ where: { id, entidadeId: ctx.entidadeId }, data: { ativo } });
  if (!r.count) return { ok: false, error: "Centro de custo não encontrado." };
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.centro.ativo", entity: "FinCentroCusto", entityId: id, before: { ativo: !ativo }, after: { ativo } }).catch(() => {});
  revalidar();
  return { ok: true };
}

// ───────────── Contas bancárias ─────────────

export async function saveContaBancaria(
  input: { id?: string; tipo: string; apelido: string; bancoCodigo: string | null; agencia: string | null; conta: string | null; saldoInicialCentavos: number; saldoInicialData: string } & ExtrasContaInput,
  entidadeId?: string,
): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const c = {
    tipo: input.tipo,
    apelido: limpar(input.apelido, 100),
    bancoCodigo: opcional(input.bancoCodigo, 3),
    agencia: opcional(input.agencia, 10),
    conta: opcional(input.conta, 20),
    saldoInicialCentavos: Number(input.saldoInicialCentavos),
    saldoInicialData: input.saldoInicialData,
  };
  const erro = erroContaBancaria(c);
  if (erro) return { ok: false, error: erro };
  const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  const extras = extrasDaConta(c.tipo, {
    limiteCentavos: num(input.limiteCentavos),
    taxaBp: num(input.taxaBp),
    fechamentoDia: num(input.fechamentoDia),
    vencimentoDia: num(input.vencimentoDia),
    contaPagamentoId: input.contaPagamentoId ? String(input.contaPagamentoId) : null,
  });
  if (!extras.ok) return { ok: false, error: extras.erro };
  if (input.id && !(await prisma.finContaBancaria.findFirst({ where: { id: input.id, entidadeId: ctx.entidadeId, tipo: { not: "ESPERA" } }, select: { id: true } })))
    return { ok: false, error: "Conta não encontrada." };
  const pagadora = extras.dados.cartaoContaPagamentoId;
  if (pagadora && (pagadora === input.id || !(await prisma.finContaBancaria.findFirst({ where: { id: pagadora, entidadeId: ctx.entidadeId, tipo: "CORRENTE", ativo: true }, select: { id: true } }))))
    return { ok: false, error: "A fatura do cartão é paga por uma conta corrente ativa desta empresa." };
  if (input.id && c.tipo !== "CORRENTE") {
    const cartao = await cartaoPagoPor(ctx.entidadeId, input.id);
    if (cartao) return { ok: false, error: cartao };
  }
  const dados = {
    ...c,
    ...extras.dados,
    chequeEspecialLimiteCentavos: extras.dados.chequeEspecialLimiteCentavos == null ? null : BigInt(extras.dados.chequeEspecialLimiteCentavos),
    saldoInicialCentavos: BigInt(c.saldoInicialCentavos),
    saldoInicialData: new Date(`${c.saldoInicialData}T00:00:00Z`),
  };
  try {
    const r = input.id
      ? await prisma.finContaBancaria.update({ where: { id: input.id }, data: dados, select: { id: true } })
      : await prisma.finContaBancaria.create({ data: { entidadeId: ctx.entidadeId, ...dados }, select: { id: true } });
    await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: input.id ? "fin.conta.update" : "fin.conta.create", entity: "FinContaBancaria", entityId: r.id, before: null, after: { ...c, ...extras.dados } }).catch(() => {});
    revalidar();
    return { ok: true, id: r.id };
  } catch (e) {
    if (isUnique(e)) return { ok: false, error: `Já existe uma conta chamada "${c.apelido}".` };
    // Saldo bloqueado (B4b): o saldo inicial não muda.
    const bloqueio = e instanceof Error ? /BLOQUEIO\|([^|]+)\|/.exec(e.message) : null;
    if (bloqueio) return { ok: false, error: bloqueio[1] };
    throw e;
  }
}

/** Erro se a conta paga a fatura de um cartão ativo (não pode sair de cena antes de trocar). */
async function cartaoPagoPor(entidadeId: string, contaId: string): Promise<string | null> {
  const cartao = await prisma.finContaBancaria.findFirst({ where: { entidadeId, tipo: "CARTAO_CREDITO", ativo: true, cartaoContaPagamentoId: contaId }, select: { apelido: true } });
  return cartao ? `Esta conta paga o cartão ${cartao.apelido}: troque a conta que paga o cartão antes.` : null;
}

export async function setContaAtiva(id: string, ativo: boolean, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if (!ativo) {
    const cartao = await cartaoPagoPor(ctx.entidadeId, id);
    if (cartao) return { ok: false, error: cartao };
  }
  const r = await prisma.finContaBancaria.updateMany({ where: { id, entidadeId: ctx.entidadeId }, data: { ativo } });
  if (!r.count) return { ok: false, error: "Conta não encontrada." };
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.conta.ativo", entity: "FinContaBancaria", entityId: id, before: { ativo: !ativo }, after: { ativo } }).catch(() => {});
  revalidar();
  return { ok: true };
}

// ───────────── Contrapartes ─────────────

export async function saveContraparte(
  input: {
    id?: string;
    tipo: string;
    nome: string;
    documento: string | null;
    registroAns: string | null;
    prazoRecebimentoDias: number | null;
    email: string | null;
    telefone: string | null;
    contaPadraoId?: string | null;
    centroPadraoId?: string | null;
    formaPadrao?: string | null;
  },
  entidadeId?: string,
): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if (!(TIPOS_CONTRAPARTE as readonly string[]).includes(input.tipo)) return { ok: false, error: "Tipo inválido." };
  const nome = limpar(input.nome, 200);
  if (!nome) return { ok: false, error: "Informe o nome." };
  const email = opcional(input.email, 200);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "E-mail inválido." };
  const prazo = input.prazoRecebimentoDias == null || (input.prazoRecebimentoDias as unknown) === "" ? null : Number(input.prazoRecebimentoDias);
  if (prazo != null && (!Number.isInteger(prazo) || prazo < 0 || prazo > 365)) return { ok: false, error: "Prazo de recebimento entre 0 e 365 dias." };

  const atual = input.id ? await prisma.finContraparte.findFirst({ where: { id: input.id, entidadeId: ctx.entidadeId }, select: { id: true } }) : null;
  if (input.id && !atual) return { ok: false, error: "Contraparte não encontrada." };

  // Padrões (1f): conta do plano que vale (matriz, na filial) e centro desta empresa, ambos ativos.
  const contaPadraoId = input.contaPadraoId ? String(input.contaPadraoId) : null;
  const centroPadraoId = input.centroPadraoId ? String(input.centroPadraoId) : null;
  if (contaPadraoId && !(await prisma.finPlanoConta.findFirst({ where: { id: contaPadraoId, entidadeId: await planoDe(ctx.entidadeId), aceitaLancamento: true, ativo: true }, select: { id: true } })))
    return { ok: false, error: "Conta padrão: escolha uma conta ativa do plano." };
  if (centroPadraoId && !(await prisma.finCentroCusto.findFirst({ where: { id: centroPadraoId, entidadeId: ctx.entidadeId, ativo: true }, select: { id: true } })))
    return { ok: false, error: "Centro padrão: escolha um centro de custo ativo desta empresa." };
  const formaPadrao = input.formaPadrao || null;
  if (formaPadrao && !ehFormaPagamento(formaPadrao)) return { ok: false, error: "Forma de pagamento padrão inválida." };

  // CNPJ fica em claro; CPF só cifrado (com os 2 últimos dígitos para a tela). Em branco na
  // edição de quem já tem CPF: mantém o que está gravado.
  let doc: { documento?: string | null; cpfCifrado?: string | null; cpfFinal?: string | null } = {};
  const bruto = input.documento?.trim();
  if (bruto) {
    const d = lerDocumento(bruto);
    if (!d) return { ok: false, error: "CPF ou CNPJ inválido." };
    doc = d.tipo === "CNPJ" ? { documento: d.valor, cpfCifrado: null, cpfFinal: null } : { documento: null, cpfCifrado: encryptToken(d.valor), cpfFinal: d.valor.slice(-2) };
  } else if (!input.id) doc = { documento: null, cpfCifrado: null, cpfFinal: null };

  const dados = { tipo: input.tipo, nome, registroAns: opcional(input.registroAns, 20), prazoRecebimentoDias: prazo, email, telefone: opcional(input.telefone, 30), contaPadraoId, centroPadraoId, formaPadrao, ...doc };
  try {
    const r = input.id
      ? await prisma.finContraparte.update({ where: { id: input.id }, data: dados, select: { id: true } })
      : await prisma.finContraparte.create({ data: { entidadeId: ctx.entidadeId, ...dados }, select: { id: true } });
    await recordAudit({
      clinicId: ctx.clinicId,
      userId: ctx.userId,
      action: input.id ? "fin.contraparte.update" : "fin.contraparte.create",
      entity: "FinContraparte",
      entityId: r.id,
      before: null,
      after: { tipo: dados.tipo, nome, documento: doc.documento ?? null, cpf: doc.cpfFinal ? `***${doc.cpfFinal}` : null },
    }).catch(() => {});
    revalidar();
    return { ok: true, id: r.id };
  } catch (e) {
    if (isUnique(e)) return { ok: false, error: "Já existe uma contraparte com este CNPJ." };
    throw e;
  }
}

export async function setContraparteAtiva(id: string, ativo: boolean, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const r = await prisma.finContraparte.updateMany({ where: { id, entidadeId: ctx.entidadeId }, data: { ativo } });
  if (!r.count) return { ok: false, error: "Contraparte não encontrada." };
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.contraparte.ativo", entity: "FinContraparte", entityId: id, before: { ativo: !ativo }, after: { ativo } }).catch(() => {});
  revalidar();
  return { ok: true };
}

// ───────────── Filiais com CNPJ próprio (só pelo BPO) ─────────────

/** Filial como entidade própria, ligada à matriz: banco, fechamento e acesso próprios. Só o
 * escritório cria (a filial entra na mesma carteira, sem sistema de clínica ligado). */
export async function createFilial(input: { nome: string; cnpj: string }, matrizId: string): Promise<Res> {
  const ctx = await resolveFinEntidade(matrizId, "fin.lancar");
  if (!ctx.viaBpo) return { ok: false, error: "Filial com CNPJ próprio é cadastrada pelo escritório." };
  const nome = limpar(input.nome, 200);
  if (!nome) return { ok: false, error: "Informe o nome da filial." };
  const d = lerDocumento(input.cnpj ?? "");
  if (!d || d.tipo !== "CNPJ") return { ok: false, error: "CNPJ da filial inválido." };
  const matriz = await prisma.finEntidade.findUniqueOrThrow({ where: { id: ctx.entidadeId }, select: { grupoId: true, escritorioId: true, regimeTributario: true } });
  if (matriz.grupoId) return { ok: false, error: "Esta empresa já é filial: cadastre a filial na matriz." };
  const repetida = await prisma.finEntidade.findFirst({ where: { grupoId: ctx.entidadeId, documento: d.valor }, select: { id: true } });
  if (repetida) return { ok: false, error: "Já existe uma filial com este CNPJ." };
  const f = await prisma.finEntidade.create({
    data: { nome, documento: d.valor, tipo: "CLINICA_PJ", grupoId: ctx.entidadeId, escritorioId: matriz.escritorioId, regimeTributario: matriz.regimeTributario, fonteLancamentos: "CONECTA" },
    select: { id: true },
  });
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.filial.create", entity: "FinEntidade", entityId: f.id, before: null, after: { nome, cnpj: d.valor, matriz: ctx.entidadeId } }).catch(() => {});
  revalidar();
  return { ok: true, id: f.id };
}
