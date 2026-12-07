import "server-only";
import { prisma } from "@/lib/prisma";
import { linhasDosPagamentos } from "./dre-titulos";

/** Juros, multa e desconto dos pagamentos de contas a pagar, por mês do pagamento (2a). O estorno
 * tem a data do pagamento, então basta deixar de fora o pagamento estornado. Quem chama já
 * conferiu o acesso e trata a tabela ausente. */
export async function pagamentosPorMes(entidadeId: string, meses: string[]) {
  const ordem = [...meses].sort();
  const [y, mm] = ordem.at(-1)!.split("-").map(Number);
  const movs = await prisma.finMovimento.findMany({
    where: {
      entidadeId,
      tipo: "BAIXA",
      estorno: { is: null },
      parcela: { titulo: { natureza: { in: ["PAGAR", "RECEBER"] } } },
      dataCaixa: { gte: new Date(`${ordem[0]}-01T00:00:00Z`), lte: new Date(Date.UTC(y, mm, 0)) },
    },
    select: { dataCaixa: true, jurosCentavos: true, multaCentavos: true, descontoCentavos: true, parcela: { select: { titulo: { select: { natureza: true } } } } },
  });
  return new Map(
    meses.map((mes) => [
      mes,
      linhasDosPagamentos(
        movs
          .filter((m) => m.dataCaixa.toISOString().slice(0, 7) === mes)
          .map((m) => ({ natureza: m.parcela?.titulo.natureza, jurosCentavos: Number(m.jurosCentavos), multaCentavos: Number(m.multaCentavos), descontoCentavos: Number(m.descontoCentavos) })),
      ),
    ]),
  );
}
