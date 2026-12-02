import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { atrasadas, faltantesDoMes, type LancadoMes, type Obrigatoria } from "./obrigatorias";

/** Leitura das contas obrigatórias para o Início e a DRE (quem chama já conferiu o acesso). */
const isMissingTable = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021";
const hojeBahia = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const SELECT = { id: true, nome: true, contaId: true, contraparteId: true, valorMedioCentavos: true, diaVencimento: true } as const;

/** O que foi lançado com competência no mês (contas a pagar não canceladas), linha a linha. */
export async function lancadosNoMes(entidadeId: string, mes: string): Promise<LancadoMes[]> {
  const aps = await prisma.finTituloApropriacao.findMany({
    where: { entidadeId, competencia: new Date(`${mes}-01T00:00:00Z`), rateio: { titulo: { natureza: "PAGAR", etapa: { not: "CANCELADO" } } } },
    select: { rateio: { select: { contaId: true, titulo: { select: { contraparteId: true, descricao: true } } } } },
    take: 5000,
  });
  return aps.map((a) => ({ contaId: a.rateio.contaId, contraparteId: a.rateio.titulo.contraparteId, descricao: a.rateio.titulo.descricao }));
}

/** Faltantes de um mês: usado aqui, no Início e na DRE arbitrada. Sem a tabela, nada. */
export async function faltantesDaEntidade(entidadeId: string, mes: string): Promise<{ faltantes: Obrigatoria[]; atrasadas: Obrigatoria[] } | null> {
  try {
    const obr = (await prisma.finContaObrigatoria.findMany({ where: { entidadeId, ativo: true }, select: SELECT })).map((o): Obrigatoria => ({ ...o, valorMedioCentavos: Number(o.valorMedioCentavos) }));
    if (!obr.length) return { faltantes: [], atrasadas: [] };
    const faltantes = faltantesDoMes(obr, await lancadosNoMes(entidadeId, mes));
    return { faltantes, atrasadas: atrasadas(faltantes, mes, hojeBahia()) };
  } catch (e) {
    if (isMissingTable(e)) return null;
    throw e;
  }
}

