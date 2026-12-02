import "server-only";
import { prisma } from "@/lib/prisma";
import { resumoTarefas } from "./tarefas";

/** Resumo das tarefas abertas de cada cliente, para a carteira (quem chama já conferiu o acesso).
 * Sem a tabela (migration não aplicada), volta vazio. */
export async function resumoTarefasPorEntidade(ids: string[], hoje: string): Promise<Map<string, { abertas: number; atrasadas: number; hoje: number }>> {
  if (!ids.length) return new Map();
  const abertas = await prisma.finTarefa
    .findMany({ where: { entidadeId: { in: ids }, concluidaEm: null }, select: { id: true, entidadeId: true, titulo: true, prazo: true } })
    .catch(() => []);
  const porEntidade = new Map<string, { id: string; titulo: string; prazo: string | null; concluidaEm: null }[]>();
  for (const t of abertas) {
    const l = porEntidade.get(t.entidadeId) ?? [];
    l.push({ id: t.id, titulo: t.titulo, prazo: t.prazo ? t.prazo.toISOString().slice(0, 10) : null, concluidaEm: null });
    porEntidade.set(t.entidadeId, l);
  }
  return new Map([...porEntidade].map(([id, l]) => [id, resumoTarefas(l, hoje)]));
}
