"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireClinicSession } from "@/lib/session";
import { recordAudit } from "@/lib/audit-server";
import { TIPOS_MEMORIA, type NotaMemoria } from "@/lib/clinic-memoria";
import { paraNota } from "@/lib/clinic-memoria-server";

/** Base interna da clínica (Prioridade 3, item 14). A equipe lê; só a gestão escreve. */
type Res = { ok: true } | { ok: false; error: string };
const isMissingTable = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";

async function ehGestao(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { isManager: true } });
  return !!u?.isManager;
}

export type MemoriaView = { disponivel: boolean; notas: NotaMemoria[]; podeEditar: boolean };

export async function getMemoriaInterna(): Promise<MemoriaView> {
  const { clinicId, userId } = await requireClinicSession();
  const podeEditar = await ehGestao(userId);
  try {
    const ms = await prisma.clinicMemoria.findMany({
      where: { clinicId, ativo: true },
      select: { id: true, tipo: true, titulo: true, conteudo: true, updatedAt: true },
      orderBy: [{ tipo: "asc" }, { titulo: "asc" }],
      take: 300,
    });
    return { disponivel: true, notas: ms.map(paraNota), podeEditar };
  } catch (e) {
    if (isMissingTable(e)) return { disponivel: false, notas: [], podeEditar };
    throw e;
  }
}

export async function salvarMemoria(input: { id?: string | null; tipo: string; titulo: string; conteudo: string }): Promise<Res> {
  const { clinicId, userId } = await requireClinicSession();
  if (!(await ehGestao(userId))) return { ok: false, error: "Só a gestão edita a base interna." };
  const tipo = String(input.tipo);
  if (!(TIPOS_MEMORIA as readonly string[]).includes(tipo)) return { ok: false, error: "Tipo inválido." };
  const titulo = String(input.titulo ?? "").trim().slice(0, 150);
  const conteudo = String(input.conteudo ?? "").trim().slice(0, 4_000);
  if (!titulo || !conteudo) return { ok: false, error: "Preencha o título e o texto." };
  try {
    if (input.id) {
      const u = await prisma.clinicMemoria.updateMany({ where: { id: input.id, clinicId, ativo: true }, data: { tipo, titulo, conteudo, atualizadoPor: userId } });
      if (!u.count) return { ok: false, error: "Nota não encontrada." };
    } else {
      await prisma.clinicMemoria.create({ data: { clinicId, tipo, titulo, conteudo, criadoPor: userId, atualizadoPor: userId } });
    }
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: "A base interna aparece depois que a atualização do banco for aplicada." };
    throw e;
  }
  revalidatePath("/clinic/ia");
  return { ok: true };
}

/** Tira a nota da base (fica guardada, desativada, para o histórico). */
export async function removerMemoria(id: string): Promise<Res> {
  const { clinicId, userId } = await requireClinicSession();
  if (!(await ehGestao(userId))) return { ok: false, error: "Só a gestão edita a base interna." };
  const u = await prisma.clinicMemoria.updateMany({ where: { id, clinicId, ativo: true }, data: { ativo: false, atualizadoPor: userId } });
  if (!u.count) return { ok: false, error: "Nota não encontrada." };
  await recordAudit({ clinicId, userId, action: "clinic.memoria.remover", entity: "ClinicMemoria", entityId: id, before: null, after: null }).catch(() => {});
  revalidatePath("/clinic/ia");
  return { ok: true };
}
