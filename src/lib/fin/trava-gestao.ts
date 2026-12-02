import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { podeCadastrarGerencial, type FinRole } from "./fin-permissions";

/** Trava do BPO sobre o cadastro da gestão (Balanço e Precificação). Sem escritório não há trava. */
export async function gestaoTravada(entidadeId: string, escritorioId: string | null): Promise<boolean> {
  if (!escritorioId) return false;
  try {
    return !!(await prisma.finTravaGestao.findUnique({ where: { entidadeId }, select: { entidadeId: true } }));
  } catch (e) {
    // Antes da migration: ninguém travou ainda.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return false;
    throw e;
  }
}

export async function podeCadastrar(ctx: { entidadeId: string; escritorioId: string | null; papel: FinRole }): Promise<boolean> {
  return podeCadastrarGerencial(ctx.papel, await gestaoTravada(ctx.entidadeId, ctx.escritorioId));
}
