"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { podeCadastrar } from "@/lib/fin/trava-gestao";
import { planoDe } from "@/lib/fin/plano-entidade";
import { arvoreCentros, type TipoCentro } from "@/lib/fin/cadastros";
import { rateioPadraoQuebrado, validarRateioPadrao } from "@/lib/fin/rateio";

/** Cadastros › Rateio padrão por conta (Fatia 1d). Grava no mesmo `padrao:<conta>` que a caixinha da
 * conta a pagar usa; ao escolher a conta, o rateio vem pronto. Conta do plano que vale (a matriz,
 * na filial); centros e rateio são da própria empresa. */

type Res = { ok: true } | { ok: false; error: string };
type Linha = { contaId: string; centroCustoId: string | null; bp: number | null; valor: number | null };
const SEM_PERMISSAO = "O escritório do BPO cuida deste cadastro para a sua clínica.";
const nomeDe = (contaId: string) => `padrao:${contaId}`;

function revalidar() {
  revalidatePath("/clinic/financeiro", "layout");
  revalidatePath("/bpo", "layout");
}

export type RateiosPadraoData = Awaited<ReturnType<typeof getRateiosPadrao>>;

export async function getRateiosPadrao(entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const [contas, centros, modelos, podeEditar] = await Promise.all([
    prisma.finPlanoConta.findMany({ where: { entidadeId: await planoDe(ctx.entidadeId), aceitaLancamento: true, ativo: true }, select: { id: true, codigo: true, nome: true }, orderBy: { codigo: "asc" } }),
    prisma.finCentroCusto.findMany({ where: { entidadeId: ctx.entidadeId }, select: { id: true, entidadeId: true, paiId: true, nome: true, tipo: true, ativo: true } }),
    prisma.finRateioModelo.findMany({ where: { entidadeId: ctx.entidadeId, ativo: true, nome: { startsWith: "padrao:" } }, select: { contaId: true, linhas: true } }),
    podeCadastrar(ctx),
  ]);
  const ativos = arvoreCentros(centros.map((c) => ({ ...c, tipo: c.tipo as TipoCentro }))).filter((c) => c.ativo);
  const contasAtivas = new Set(contas.map((c) => c.id));
  const centrosAtivos = new Set(ativos.map((c) => c.id));
  const rotulo = new Map(contas.map((c) => [c.id, `${c.codigo} · ${c.nome}`]));
  return {
    podeEditar,
    contas: contas.map((c) => ({ id: c.id, rotulo: rotulo.get(c.id)! })),
    centros: ativos.map((c) => ({ id: c.id, caminho: c.caminho })),
    padroes: modelos
      .filter((m) => m.contaId)
      .map((m) => {
        const linhas = m.linhas as unknown as Linha[];
        return { contaId: m.contaId!, conta: rotulo.get(m.contaId!) ?? "Conta desativada", quebrado: rateioPadraoQuebrado(linhas, contasAtivas, centrosAtivos), linhas };
      })
      .sort((a, b) => a.conta.localeCompare(b.conta, "pt-BR", { numeric: true })),
  };
}

export async function salvarRateioPadrao(input: { contaId: string; linhas: { centroCustoId: string; bp: number }[] }, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!(await podeCadastrar(ctx))) return { ok: false, error: SEM_PERMISSAO };
  const contaId = String(input.contaId);
  const conta = await prisma.finPlanoConta.findFirst({ where: { id: contaId, entidadeId: await planoDe(ctx.entidadeId), aceitaLancamento: true, ativo: true }, select: { id: true } });
  if (!conta) return { ok: false, error: "Escolha uma conta ativa do plano." };
  const entrada = (Array.isArray(input.linhas) ? input.linhas : []).map((l) => ({ centroCustoId: String(l?.centroCustoId ?? ""), bp: Number(l?.bp) }));
  const centros = await prisma.finCentroCusto.findMany({ where: { entidadeId: ctx.entidadeId }, select: { id: true, ativo: true } });
  const erro = validarRateioPadrao(entrada, centros);
  if (erro) return { ok: false, error: erro };

  const linhas: Linha[] = entrada.map((l) => ({ contaId, centroCustoId: l.centroCustoId, bp: l.bp, valor: null }));
  const nome = nomeDe(contaId);
  const modelo = await prisma.finRateioModelo.upsert({
    where: { entidadeId_nome: { entidadeId: ctx.entidadeId, nome } },
    create: { entidadeId: ctx.entidadeId, nome, contaId, linhas },
    update: { linhas, ativo: true },
    select: { id: true },
  });
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.rateio_padrao.save", entity: "FinRateioModelo", entityId: modelo.id, before: null, after: { contaId, linhas } }).catch(() => {});
  revalidar();
  return { ok: true };
}

export async function removerRateioPadrao(contaId: string, entidadeId?: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!(await podeCadastrar(ctx))) return { ok: false, error: SEM_PERMISSAO };
  await prisma.finRateioModelo.updateMany({ where: { entidadeId: ctx.entidadeId, nome: nomeDe(String(contaId)) }, data: { ativo: false } });
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.rateio_padrao.remove", entity: "FinRateioModelo", entityId: nomeDe(String(contaId)), before: null, after: { ativo: false } }).catch(() => {});
  revalidar();
  return { ok: true };
}
