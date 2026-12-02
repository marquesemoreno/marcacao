import "server-only";
import { prisma } from "@/lib/prisma";
import { blocoMemoria, memoriaRelevante, TIPOS_MEMORIA, type NotaMemoria, type TipoMemoria } from "./clinic-memoria";

/** Tamanho máximo da base interna no prompt do Copiloto da Recepção (~1.500 tokens). */
const LIMITE_CHARS = 6_000;

export const paraNota = (m: { id: string; tipo: string; titulo: string; conteudo: string; updatedAt: Date }): NotaMemoria => ({
  id: m.id,
  tipo: (TIPOS_MEMORIA as readonly string[]).includes(m.tipo) ? (m.tipo as TipoMemoria) : "OUTRO",
  titulo: m.titulo,
  conteudo: m.conteudo,
  atualizadoEm: m.updatedAt.toISOString().slice(0, 10),
});

/** Bloco da base interna para o Copiloto da Recepção ("" sem notas ou sem a tabela). */
export async function memoriaParaCopiloto(clinicId: string, pergunta: string): Promise<string> {
  const ms = await prisma.clinicMemoria.findMany({
    where: { clinicId, ativo: true },
    select: { id: true, tipo: true, titulo: true, conteudo: true, updatedAt: true },
    orderBy: { updatedAt: "desc" },
    take: 300,
  });
  return blocoMemoria(memoriaRelevante(ms.map(paraNota), pergunta, LIMITE_CHARS));
}
