"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { finCan } from "@/lib/fin/fin-permissions";
import { recordAudit } from "@/lib/audit-server";
import { abaDaChave, ordenarTarefas, roteiroFaltante, situacaoTarefa, type SituacaoTarefa } from "@/lib/fin/tarefas";

/** Tarefas do BPO num cliente (Prioridade 3, item 13). Só pela carteira: a entidade vem sempre. */
type Res = { ok: true } | { ok: false; error: string };
const isMissingTable = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";
const SEM_TABELA = "As tarefas aparecem depois que a atualização do banco (tarefas do BPO) for aplicada.";
const hojeBahia = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const revalidar = () => revalidatePath("/bpo", "layout");

/** Membros ativos do escritório dono da entidade: quem pode ser responsável. */
async function responsaveis(escritorioId: string | null) {
  if (!escritorioId) return [];
  const ms = await prisma.finMembro.findMany({ where: { escritorioId, ativo: true }, select: { userId: true, user: { select: { name: true } } } });
  return ms.map((m) => ({ id: m.userId, nome: m.user.name })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export type TarefaItem = {
  id: string;
  titulo: string;
  descricao: string | null;
  responsavelId: string | null;
  responsavel: string | null;
  prazo: string | null;
  mesRef: string | null;
  aba: string | null;
  concluidaEm: string | null;
  situacao: SituacaoTarefa;
};

export async function getTarefas(entidadeId: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const hoje = hojeBahia();
  try {
    const [lista, pessoas] = await Promise.all([
      prisma.finTarefa.findMany({ where: { entidadeId: ctx.entidadeId }, orderBy: { createdAt: "desc" }, take: 500 }),
      responsaveis(ctx.escritorioId),
    ]);
    const nome = new Map(pessoas.map((p) => [p.id, p.nome]));
    const itens: TarefaItem[] = ordenarTarefas(
      lista.map((t) => ({
        id: t.id,
        titulo: t.titulo,
        descricao: t.descricao,
        responsavelId: t.responsavelId,
        responsavel: t.responsavelId ? (nome.get(t.responsavelId) ?? "fora do escritório") : null,
        prazo: t.prazo ? t.prazo.toISOString().slice(0, 10) : null,
        mesRef: t.mesRef,
        aba: abaDaChave(t.chave),
        concluidaEm: t.concluidaEm ? t.concluidaEm.toISOString() : null,
        situacao: "DEPOIS" as SituacaoTarefa,
      })),
    ).map((t) => ({ ...t, situacao: situacaoTarefa(t, hoje) }));
    const [y, m] = hoje.split("-").map(Number);
    const mesFechamento = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
    return { ok: true as const, itens, responsaveis: pessoas, hoje, mesFechamento, podeEditar: finCan(ctx.papel, "fin.lancar"), meuId: ctx.userId };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false as const, error: SEM_TABELA };
    throw e;
  }
}

export async function salvarTarefa(
  input: { id?: string | null; titulo: string; descricao?: string | null; responsavelId?: string | null; prazo?: string | null },
  entidadeId: string,
): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const titulo = String(input.titulo ?? "").trim().slice(0, 200);
  if (!titulo) return { ok: false, error: "Escreva o que precisa ser feito." };
  const prazo = input.prazo ? String(input.prazo) : null;
  if (prazo && !DATA.test(prazo)) return { ok: false, error: "Prazo inválido." };
  const responsavelId = input.responsavelId || null;
  if (responsavelId && !(await responsaveis(ctx.escritorioId)).some((p) => p.id === responsavelId)) return { ok: false, error: "O responsável precisa ser do escritório." };
  const data = { titulo, descricao: input.descricao?.trim().slice(0, 2000) || null, responsavelId, prazo: prazo ? new Date(`${prazo}T00:00:00Z`) : null };
  try {
    if (input.id) {
      const u = await prisma.finTarefa.updateMany({ where: { id: input.id, entidadeId: ctx.entidadeId }, data });
      if (!u.count) return { ok: false, error: "Tarefa não encontrada." };
    } else {
      await prisma.finTarefa.create({ data: { ...data, entidadeId: ctx.entidadeId, criadoPor: ctx.userId } });
    }
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: SEM_TABELA };
    throw e;
  }
  revalidar();
  return { ok: true };
}

export async function concluirTarefa(id: string, feita: boolean, entidadeId: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const u = await prisma.finTarefa.updateMany({
    where: { id, entidadeId: ctx.entidadeId },
    data: feita ? { concluidaEm: new Date(), concluidaPor: ctx.userId } : { concluidaEm: null, concluidaPor: null },
  });
  if (!u.count) return { ok: false, error: "Tarefa não encontrada." };
  revalidar();
  return { ok: true };
}

export async function removerTarefa(id: string, entidadeId: string): Promise<Res> {
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  const t = await prisma.finTarefa.findFirst({ where: { id, entidadeId: ctx.entidadeId }, select: { titulo: true } });
  if (!t) return { ok: false, error: "Tarefa não encontrada." };
  await prisma.finTarefa.delete({ where: { id } });
  await recordAudit({ clinicId: ctx.clinicId, userId: ctx.userId, action: "fin.tarefa.remover", entity: "FinTarefa", entityId: id, before: { titulo: t.titulo }, after: null }).catch(() => {});
  revalidar();
  return { ok: true };
}

/** Gera os passos do roteiro do fechamento de `mes` que ainda não existem. */
export async function gerarRoteiroFechamento(mes: string, responsavelId: string | null, entidadeId: string): Promise<{ ok: true; criadas: number } | { ok: false; error: string }> {
  if (!MES.test(mes ?? "")) return { ok: false, error: "Mês inválido." };
  const ctx = await resolveFinEntidade(entidadeId, "fin.lancar");
  if (responsavelId && !(await responsaveis(ctx.escritorioId)).some((p) => p.id === responsavelId)) return { ok: false, error: "O responsável precisa ser do escritório." };
  try {
    const existentes = await prisma.finTarefa.findMany({ where: { entidadeId: ctx.entidadeId, mesRef: mes, chave: { not: null } }, select: { chave: true } });
    const novos = roteiroFaltante(
      mes,
      existentes.map((e) => e.chave!),
    );
    if (!novos.length) return { ok: true, criadas: 0 };
    const r = await prisma.finTarefa.createMany({
      data: novos.map((n) => ({ entidadeId: ctx.entidadeId, titulo: n.titulo, chave: n.chave, mesRef: n.mesRef, prazo: new Date(`${n.prazo}T00:00:00Z`), responsavelId, criadoPor: ctx.userId })),
      skipDuplicates: true,
    });
    revalidar();
    return { ok: true, criadas: r.count };
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: SEM_TABELA };
    throw e;
  }
}
