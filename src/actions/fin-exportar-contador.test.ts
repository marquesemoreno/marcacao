import { beforeEach, describe, expect, it, vi } from "vitest";

/** 3e: o servidor lê o mês e devolve as duas planilhas prontas (e os links da pasta, no pacote). */

const m = vi.hoisted(() => ({
  prisma: {
    finMovimento: { findMany: vi.fn() },
    finTituloApropriacao: { findMany: vi.fn() },
    finFechamentoArquivo: { findMany: vi.fn() },
  },
  resolveFinEntidade: vi.fn(),
  createSignedUrls: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: m.resolveFinEntidade }));
vi.mock("@/lib/supabase-server", () => ({ WHATSAPP_MEDIA_BUCKET: "b", getSupabaseServerClient: () => ({ storage: { from: () => ({ createSignedUrls: m.createSignedUrls }) } }) }));

import { exportarMesContador } from "./fin-exportar-contador";

const titulo = {
  descricao: "Luz",
  documentoNumero: "NF 1",
  contraparte: { nome: "Coelba", documento: "11222333000181", cpfFinal: null },
  rateios: [{ valorCentavos: BigInt(10_000), conta: { codigo: "4.2.04", nome: "Energia" }, centroCusto: { nome: "Sede" } }],
};
const d = (s: string) => new Date(`${s}T00:00:00Z`);

beforeEach(() => {
  vi.resetAllMocks();
  m.resolveFinEntidade.mockResolvedValue({ entidadeId: "e1", papel: "CONTADOR" });
  m.prisma.finMovimento.findMany.mockResolvedValue([
    { dataCaixa: d("2026-12-10"), tipo: "BAIXA", valorCentavos: BigInt(-10_000), jurosCentavos: BigInt(0), multaCentavos: BigInt(0), descontoCentavos: BigInt(0), descricao: null, conta: { apelido: "Itaú" }, conciliacoes: [{ id: "c" }], estorno: null, estornoDeId: null, estornoDe: null, parcela: { titulo } },
    { dataCaixa: d("2026-12-13"), tipo: "ESTORNO", valorCentavos: BigInt(990), jurosCentavos: BigInt(0), multaCentavos: BigInt(0), descontoCentavos: BigInt(0), descricao: "Estorno tarifa", conta: { apelido: "Itaú" }, conciliacoes: [], estorno: null, estornoDeId: "m9", estornoDe: { tipo: "TARIFA", parcela: null }, parcela: null },
    { dataCaixa: d("2026-12-12"), tipo: "ESTORNO", valorCentavos: BigInt(10_000), jurosCentavos: BigInt(0), multaCentavos: BigInt(0), descontoCentavos: BigInt(0), descricao: "Estorno", conta: { apelido: "Itaú" }, conciliacoes: [], estorno: null, estornoDeId: "m1", estornoDe: { tipo: "BAIXA", parcela: { titulo } }, parcela: null },
  ]);
  m.prisma.finTituloApropriacao.findMany.mockResolvedValue([
    {
      valorCentavos: BigInt(10_000),
      rateio: {
        conta: { codigo: "4.2.04", nome: "Energia" },
        centroCusto: null,
        titulo: { ...titulo, natureza: "PAGAR", etapa: "APROVADO", dataEmissao: d("2026-12-01"), parcelas: [{ vencimento: d("2027-01-10"), status: "QUITADA" }, { vencimento: d("2027-02-10"), status: "ABERTA" }] },
      },
    },
    {
      valorCentavos: BigInt(5_000),
      rateio: {
        conta: { codigo: "1.5", nome: "Outras receitas" },
        centroCusto: null,
        titulo: { ...titulo, descricao: "Sala", natureza: "RECEBER", etapa: "PAGO", dataEmissao: d("2026-12-02"), parcelas: [{ vencimento: d("2026-12-20"), status: "QUITADA" }, { vencimento: d("2027-01-20"), status: "CANCELADA" }] },
      },
    },
  ]);
  m.prisma.finFechamentoArquivo.findMany.mockResolvedValue([
    { storagePath: "p/1", nomeArquivo: "extrato.pdf" },
    { storagePath: "p/2", nomeArquivo: "extrato.pdf" },
  ]);
  m.createSignedUrls.mockResolvedValue({ data: [{ path: "p/1", signedUrl: "https://u/1" }, { path: "p/2", signedUrl: null }] });
});

describe("exportarMesContador", () => {
  it("quem só vê o financeiro baixa; mês inválido é recusado", async () => {
    expect(await exportarMesContador("2026-13", false, "e1")).toEqual({ ok: false, error: "Mês inválido." });
    await exportarMesContador("2026-12", false, "e1");
    expect(m.resolveFinEntidade).toHaveBeenCalledWith("e1", "fin.ver");
    expect(m.prisma.finMovimento.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "e1", dataCaixa: { gte: d("2026-12-01"), lte: d("2026-12-31") } });
    expect(m.prisma.finTituloApropriacao.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "e1", competencia: d("2026-12-01") });
  });

  it("caixa: estorno classificado pelo pagamento que desfaz e conta como conciliado (par neutro)", async () => {
    const r = await exportarMesContador("2026-12", false, "e1");
    if (!r.ok) throw new Error(r.error);
    expect(r.caixa.split("\r\n").filter((_, i) => i === 1 || i === 3)).toEqual([
      "10/12/2026;Itaú;Pagamento;Luz;Coelba;11.222.333/0001-81;NF 1;4.2.04 Energia;Sede;-100,00;;;;Sim",
      "12/12/2026;Itaú;Estorno;Luz;Coelba;11.222.333/0001-81;NF 1;4.2.04 Energia;Sede;100,00;;;;Sim",
    ]);
    expect(r.caixa.split("\r\n")[2]).toBe("13/12/2026;Itaú;Estorno;Estorno tarifa;;;;Tarifas bancárias;;9,90;;;;Sim");
    expect(r.arquivos).toEqual([]);
    expect(m.prisma.finFechamentoArquivo.findMany).not.toHaveBeenCalled();
  });

  it("competência: situação pelas parcelas e vencimento da 1ª em aberto", async () => {
    const r = await exportarMesContador("2026-12", false, "e1");
    if (!r.ok) throw new Error(r.error);
    expect(r.competencia.split("\r\n")[1]).toBe("12/2026;A pagar;01/12/2026;10/02/2027;Luz;Coelba;11.222.333/0001-81;NF 1;4.2.04 Energia;;-100,00;Paga em parte");
    // parcela cancelada não conta: o que sobrou está pago
    expect(r.competencia.split("\r\n")[2]).toBe("12/2026;A receber;02/12/2026;;Sala;Coelba;11.222.333/0001-81;NF 1;1.5 Outras receitas;;50,00;Recebida");
  });

  it("pacote: links da pasta com nome único; o que não gerou link vai para faltando", async () => {
    const r = await exportarMesContador("2026-12", true, "e1");
    if (!r.ok) throw new Error(r.error);
    expect(m.prisma.finFechamentoArquivo.findMany.mock.calls[0][0].where).toEqual({ entidadeId: "e1", competencia: "2026-12" });
    expect(m.createSignedUrls).toHaveBeenCalledWith(["p/1", "p/2"], 300);
    expect(r.arquivos).toEqual([{ nome: "extrato.pdf", url: "https://u/1" }]);
    expect(r.faltando).toEqual(["extrato (2).pdf"]);
  });
});
