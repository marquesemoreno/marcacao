"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveFinClinic } from "@/lib/fin/fin-access";
import { fetchBridgeConvenioLots } from "@/lib/hospital-bridge";
import { parseBridgeConvenios } from "@/lib/fin/convenios";
import { addDays } from "@/lib/fin/open-items";
import { cicloFinanceiro, prazoMedio, type Quitacao } from "@/lib/fin/prazo-medio";

const hojeBr = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Fluxo de caixa › Prazo médio (4c): contas quitadas nos últimos 90 ou 365 dias. Pagamento =
 * contas a pagar do Conecta; recebimento = contas a receber do Conecta + lotes de convênio pela
 * ponte. Particular não entra: o sistema da clínica não manda a data do recebimento. */
export async function getPrazoMedio(dias: number, entidadeId?: string) {
  const { clinicId } = await resolveFinClinic(entidadeId, "fin.ver");
  const periodo = dias === 365 ? 365 : 90;
  const hoje = hojeBr();
  const desde = addDays(hoje, -periodo);

  const [baixas, convenios] = await Promise.all([baixasDoConecta(clinicId, desde), lotesPagos(clinicId, desde, hoje)]);
  const pagar = prazoMedio(baixas.pagar);
  const receber = prazoMedio([...baixas.receber, ...(convenios ?? [])]);
  return {
    periodo,
    desde,
    pagar,
    receber,
    convenioLido: convenios !== null,
    ciclo: cicloFinanceiro(receber.prazoDias, pagar.prazoDias),
  };
}

async function baixasDoConecta(clinicId: string, desde: string) {
  const vazio = { pagar: [] as Quitacao[], receber: [] as Quitacao[] };
  try {
    const ent = await prisma.finEntidade.findUnique({ where: { clinicId }, select: { id: true } });
    if (!ent) return vazio;
    const movs = await prisma.finMovimento.findMany({
      where: { entidadeId: ent.id, tipo: "BAIXA", estorno: { is: null }, parcelaId: { not: null }, dataCaixa: { gte: new Date(`${desde}T00:00:00Z`) } },
      select: {
        dataCaixa: true,
        valorCentavos: true,
        principalCentavos: true,
        parcela: { select: { vencimento: true, titulo: { select: { natureza: true, dataEmissao: true, contraparte: { select: { id: true, nome: true } } } } } },
      },
    });
    for (const m of movs) {
      const t = m.parcela!.titulo;
      const q: Quitacao = {
        chave: t.contraparte?.id ?? "-",
        nome: t.contraparte?.nome ?? "Sem contato informado",
        emissao: ymd(t.dataEmissao),
        vencimento: ymd(m.parcela!.vencimento),
        pagoEm: ymd(m.dataCaixa),
        // Baixa parcial conta pelo que abateu da parcela.
        centavos: Math.abs(Number(m.principalCentavos ?? m.valorCentavos)),
      };
      (t.natureza === "RECEBER" ? vazio.receber : vazio.pagar).push(q);
    }
    return vazio;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return vazio;
    throw e;
  }
}

/** Lotes de convênio pagos no período: do fechamento do lote ao recebimento. null = ponte fora. */
async function lotesPagos(clinicId: string, desde: string, hoje: string): Promise<Quitacao[] | null> {
  // Lote pago agora pode ter fechado bem antes: busca um ano a mais de fechamentos.
  const r = await fetchBridgeConvenioLots(clinicId, addDays(desde, -365)).catch(() => null);
  if (!r?.ok) return null;
  const dados = parseBridgeConvenios(r.data);
  if (!dados) return null;
  return dados.lotes
    .filter((l) => l.quitadoEm && l.quitadoEm >= desde && l.quitadoEm <= hoje && l.recebidoCentavos > 0)
    .map((l) => ({ chave: `convenio:${l.convenio}`, nome: `Convênio ${l.convenio}`, emissao: l.emissao, vencimento: l.vencimento, pagoEm: l.quitadoEm!, centavos: l.recebidoCentavos }));
}
