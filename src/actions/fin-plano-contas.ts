"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { podeCadastrar } from "@/lib/fin/trava-gestao";
import { donoDoPlano, garantirPlanoProprio, planoDe } from "@/lib/fin/plano-entidade";
import { compararCodigo, normalizarPalavras, proximoCodigo, validarEdicao } from "@/lib/fin/plano-contas";
import { fluxoPadrao, type DreGroup } from "@/lib/fin/chart-of-accounts";

/** Cadastros › Plano de contas da empresa (Fatia 1b-2). Edita quem pode cadastrar (BPO; gestão
 * quando o escritório não travou). A 1ª edição copia o modelo para a empresa. */

type Res = { ok: true } | { ok: false; error: string };
const SEM_PERMISSAO = "O escritório do BPO cuida deste cadastro para a sua clínica.";
const limpar = (s: unknown, max: number) => (typeof s === "string" ? s.trim().slice(0, max) : "");

function revalidar() {
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/bpo", "layout");
}

export type PlanoContasData = Awaited<ReturnType<typeof getPlanoContas>>;

export async function getPlanoContas(entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const [plano, dono, pode] = await Promise.all([planoDe(ctx.entidadeId), donoDoPlano(ctx.entidadeId), podeCadastrar(ctx)]);
  const contas = await prisma.finPlanoConta.findMany({
    where: { entidadeId: plano },
    select: { id: true, codigo: true, nome: true, grupoDre: true, aceitaLancamento: true, tipoFluxo: true, palavrasChave: true, ativo: true, papelSistema: true },
  });
  // shortcut: no modelo, "tem lançamento" conta o de qualquer empresa; a regra vale de novo na cópia ao gravar.
  const usadas = await prisma.finTituloRateio.findMany({ where: { contaId: { in: contas.map((c) => c.id) } }, distinct: ["contaId"], select: { contaId: true } });
  const comLancamento = new Set(usadas.map((u) => u.contaId));
  return {
    contas: contas.sort((a, b) => compararCodigo(a.codigo, b.codigo)).map((c) => ({ ...c, temLancamento: comLancamento.has(c.id) })),
    proprio: plano !== null,
    daMatriz: dono !== ctx.entidadeId,
    podeEditar: pode && dono === ctx.entidadeId,
  };
}

/** Confere permissão e filial; copia o plano na 1ª edição. Devolve o dono do plano ou o erro. */
async function paraEditar(entidadeId: string | undefined): Promise<{ ok: false; erro: string } | { ok: true; ctx: Awaited<ReturnType<typeof resolveFinEntidade>>; dono: string }> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!(await podeCadastrar(ctx))) return { ok: false, erro: SEM_PERMISSAO };
  if ((await donoDoPlano(ctx.entidadeId)) !== ctx.entidadeId) return { ok: false, erro: "Filial usa o plano da matriz: edite pela matriz." };
  return { ok: true, ctx, dono: await garantirPlanoProprio(ctx.entidadeId) };
}

export async function criarConta(input: { paiCodigo: string; nome: string; palavras?: string; tipoFluxo?: string }, entidadeId?: string): Promise<Res> {
  const p = await paraEditar(entidadeId);
  if (!p.ok) return { ok: false, error: p.erro };
  const nome = limpar(input.nome, 120);
  if (!nome) return { ok: false, error: "Dê um nome à conta." };
  const contas = await prisma.finPlanoConta.findMany({ where: { entidadeId: p.dono }, select: { id: true, codigo: true, grupoDre: true, aceitaLancamento: true } });
  const pai = contas.find((c) => c.codigo === input.paiCodigo);
  if (!pai || pai.aceitaLancamento) return { ok: false, error: "Escolha um grupo do plano." };
  const codigo = proximoCodigo(pai.codigo, contas.map((c) => c.codigo));
  if (!codigo) return { ok: false, error: "Este grupo não aceita mais contas." };
  const tipoFluxo = input.tipoFluxo || fluxoPadrao(pai.grupoDre as DreGroup);
  if (!tipoFluxo) return { ok: false, error: "Escolha o tipo de fluxo (investimento ou financiamento)." };
  const erro = validarEdicao({ aceitaLancamento: true, papelSistema: null, grupoDre: pai.grupoDre, tipoFluxo: null }, { tipoFluxo }, false);
  if (erro) return { ok: false, error: erro };
  try {
    const nova = await prisma.finPlanoConta.create({
      data: { entidadeId: p.dono, paiId: pai.id, codigo, nome, grupoDre: pai.grupoDre, aceitaLancamento: true, tipoFluxo, palavrasChave: normalizarPalavras(input.palavras ?? "") },
      select: { id: true },
    });
    await recordAudit({ clinicId: p.ctx.clinicId, userId: p.ctx.userId, action: "fin.plano.create", entity: "FinPlanoConta", entityId: nova.id, before: null, after: { codigo, nome, tipoFluxo } }).catch(() => {});
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, error: "Outra conta acabou de ser criada neste grupo. Tente de novo." };
    throw e;
  }
  revalidar();
  return { ok: true };
}

export async function editarConta(id: string, m: { nome?: string; palavras?: string; tipoFluxo?: string; ativo?: boolean }, entidadeId?: string): Promise<Res> {
  const p = await paraEditar(entidadeId);
  if (!p.ok) return { ok: false, error: p.erro };
  // A tela pode ter o id do modelo (aberta antes da cópia): vale a cópia da empresa de mesmo código.
  const alvo = await prisma.finPlanoConta.findUnique({ where: { id: String(id) }, select: { codigo: true, entidadeId: true } });
  if (!alvo || (alvo.entidadeId !== null && alvo.entidadeId !== p.dono)) return { ok: false, error: "Conta não encontrada." };
  const conta = await prisma.finPlanoConta.findUnique({ where: { entidadeId_codigo: { entidadeId: p.dono, codigo: alvo.codigo } } });
  if (!conta) return { ok: false, error: "Conta não encontrada." };

  const mudanca = { nome: m.nome === undefined ? undefined : limpar(m.nome, 120), tipoFluxo: m.tipoFluxo, ativo: m.ativo === undefined ? undefined : !!m.ativo };
  const temLancamento = (await prisma.finTituloRateio.count({ where: { contaId: conta.id } })) > 0;
  const erro = validarEdicao(conta, mudanca, temLancamento);
  if (erro) return { ok: false, error: erro };

  const data = {
    ...(mudanca.nome !== undefined && { nome: mudanca.nome }),
    ...(mudanca.tipoFluxo !== undefined && { tipoFluxo: mudanca.tipoFluxo }),
    ...(mudanca.ativo !== undefined && { ativo: mudanca.ativo }),
    ...(m.palavras !== undefined && { palavrasChave: normalizarPalavras(m.palavras) }),
  };
  await prisma.finPlanoConta.update({ where: { id: conta.id }, data });
  await recordAudit({
    clinicId: p.ctx.clinicId,
    userId: p.ctx.userId,
    action: "fin.plano.update",
    entity: "FinPlanoConta",
    entityId: conta.id,
    before: { nome: conta.nome, tipoFluxo: conta.tipoFluxo, ativo: conta.ativo, palavrasChave: conta.palavrasChave },
    after: data,
  }).catch(() => {});
  revalidar();
  return { ok: true };
}
