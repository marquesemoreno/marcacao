import "server-only";
import { prisma } from "@/lib/prisma";
import type { UsoIa } from "./ai-gateway";
import { resumoUsoMes, type LinhaUso } from "./ai-uso";

const diaBahia = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

/** Soma uma chamada no dia/função/modelo da clínica (atômico: duas chamadas ao mesmo tempo não
 * se perdem). Chamado pelo portão da IA (ai-gateway.ts) sem esperar. */
export async function somarUsoIa(u: UsoIa): Promise<void> {
  const dia = diaBahia();
  await prisma.$executeRaw`
    INSERT INTO "ai_usos" ("id", "clinic_id", "dia", "feature", "modelo", "chamadas", "tokens_entrada", "tokens_saida", "updated_at")
    VALUES (${`${u.clinicId}:${dia}:${u.feature}:${u.modelo}`.slice(0, 190)}, ${u.clinicId}, ${dia}::date, ${u.feature}, ${u.modelo.slice(0, 80)}, 1, ${u.tokensEntrada}, ${u.tokensSaida}, now())
    ON CONFLICT ("clinic_id", "dia", "feature", "modelo") DO UPDATE SET
      "chamadas" = "ai_usos"."chamadas" + 1,
      "tokens_entrada" = "ai_usos"."tokens_entrada" + EXCLUDED."tokens_entrada",
      "tokens_saida" = "ai_usos"."tokens_saida" + EXCLUDED."tokens_saida",
      "updated_at" = now()`;
}

/** Linhas de uso de um mês (AAAA-MM) de uma ou mais clínicas. */
export async function linhasUsoMes(clinicIds: string[], mes: string): Promise<(LinhaUso & { clinicId: string })[]> {
  const [y, m] = mes.split("-").map(Number);
  const ini = new Date(Date.UTC(y, m - 1, 1));
  const fim = new Date(Date.UTC(y, m, 1));
  const rows = await prisma.aiUso.findMany({
    where: { clinicId: { in: clinicIds }, dia: { gte: ini, lt: fim } },
    select: { clinicId: true, dia: true, feature: true, chamadas: true, tokensEntrada: true, tokensSaida: true },
  });
  return rows.map((r) => ({ clinicId: r.clinicId, dia: r.dia.toISOString().slice(0, 10), feature: r.feature, chamadas: r.chamadas, tokensEntrada: Number(r.tokensEntrada), tokensSaida: Number(r.tokensSaida) }));
}

/** Resumo do mês de uma clínica, com o limite dela (null sem a tabela). */
export async function resumoUsoDaClinica(clinicId: string, mes: string) {
  try {
    const [linhas, lim] = await Promise.all([linhasUsoMes([clinicId], mes), prisma.aiLimite.findUnique({ where: { clinicId }, select: { limiteTokensMes: true } })]);
    return resumoUsoMes(linhas, { mes, hoje: diaBahia(), limiteTokens: lim ? Number(lim.limiteTokensMes) : null });
  } catch {
    return null;
  }
}
