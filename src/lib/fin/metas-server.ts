import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { metaDoMes, META_PADRAO, type Meta } from "./metas";

const n = (v: bigint | null) => (v == null ? null : Number(v));

/** Meta valendo no mês (a própria ou a padrão). Sem a tabela: null. Quem chama já conferiu o acesso. */
export async function metaDaEntidade(entidadeId: string, mes: string): Promise<{ meta: Meta | null; propria: boolean } | null> {
  try {
    const linhas = await prisma.finMeta.findMany({
      where: { entidadeId, mes: { in: [mes, META_PADRAO] } },
      select: { mes: true, receitaCentavos: true, resultadoCentavos: true, gastoMaxCentavos: true },
    });
    const metas: Meta[] = linhas.map((m) => ({ mes: m.mes, receitaCentavos: n(m.receitaCentavos), resultadoCentavos: n(m.resultadoCentavos), gastoMaxCentavos: n(m.gastoMaxCentavos) }));
    const meta = metaDoMes(metas, mes);
    return { meta, propria: meta?.mes === mes };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return null;
    throw e;
  }
}
