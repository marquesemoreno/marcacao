import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/fin/fin-access", () => ({ resolveFinEntidade: vi.fn() }));

import { baixarNaTx } from "./conciliacao-nucleo";

/** Núcleo da baixa: a conta a receber (2e-2) entra no banco com valor positivo. */

const ctx = { entidadeId: "e1", userId: "u1", clinicId: "c1", escritorioId: null, viaBpo: false, papel: "GESTOR" } as unknown as Parameters<typeof baixarNaTx>[1];
const tx = {
  finParcela: { findFirst: vi.fn(), update: vi.fn() },
  finContaBancaria: { findFirst: vi.fn() },
  finMovimento: { create: vi.fn() },
  finTitulo: { updateMany: vi.fn() },
  finEvento: { create: vi.fn() },
};
const parcela = (natureza: string) => ({
  id: "p1",
  valorCentavos: BigInt(10000),
  titulo: { id: "t1", natureza, etapa: "APROVADO", versao: 1, descricao: "Aluguel", parcelas: [{ id: "p1", status: "ABERTA" }] },
  movimentos: [],
});
const B = { parcelaId: "p1", contaBancariaId: "b1", data: "2026-12-07", desconto: 0, juros: 0, multa: 0, origem: "CONECTA" as const, sentido: undefined as "ENTRADA" | "SAIDA" | undefined };
const baixar = (b: Partial<typeof B> & { pago: number }) => baixarNaTx(tx as unknown as Parameters<typeof baixarNaTx>[0], ctx, { ...B, ...b });

beforeEach(() => {
  for (const t of Object.values(tx)) for (const f of Object.values(t)) f.mockReset();
  tx.finContaBancaria.findFirst.mockResolvedValue({ id: "b1" });
  tx.finMovimento.create.mockResolvedValue({ id: "m1" });
  tx.finTitulo.updateMany.mockResolvedValue({ count: 1 });
});

describe("baixarNaTx · pagar e receber", () => {
  it("procura a parcela de conta a pagar ou a receber da empresa", async () => {
    tx.finParcela.findFirst.mockResolvedValue(parcela("PAGAR"));
    await baixar({ pago: 10000 });
    expect(tx.finParcela.findFirst.mock.calls[0][0].where).toEqual({ id: "p1", titulo: { entidadeId: "e1", natureza: { in: ["PAGAR", "RECEBER"] } } });
  });

  it("pagamento sai da conta (negativo); recebimento entra (positivo)", async () => {
    tx.finParcela.findFirst.mockResolvedValue(parcela("PAGAR"));
    await baixar({ pago: 10000 });
    tx.finParcela.findFirst.mockResolvedValue(parcela("RECEBER"));
    await baixar({ pago: 10000 });
    expect(tx.finMovimento.create.mock.calls.map((c) => c[0].data.valorCentavos)).toEqual([BigInt(-10000), BigInt(10000)]);
    expect(tx.finTitulo.updateMany.mock.calls[1][0].data).toMatchObject({ status: "QUITADO", etapa: "PAGO" });
  });

  it("recebimento em parte fica registrado com a palavra certa", async () => {
    tx.finParcela.findFirst.mockResolvedValue(parcela("RECEBER"));
    await baixar({ pago: 4000 });
    expect(tx.finEvento.create.mock.calls[0][0].data.motivo).toMatch(/^Recebido em parte: R\$\s?40,00 \(faltam R\$\s?60,00\)$/);
    expect(tx.finTitulo.updateMany.mock.calls[0][0].data).toMatchObject({ etapa: "APROVADO" });
  });

  it("vindo do extrato: entrada só recebe conta a receber; saída só paga conta a pagar; nunca além do que falta", async () => {
    tx.finParcela.findFirst.mockResolvedValue(parcela("PAGAR"));
    await expect(baixar({ pago: 10000, sentido: "ENTRADA" })).rejects.toThrow("Entrada no banco não paga conta a pagar: lance como ajuste.");
    tx.finParcela.findFirst.mockResolvedValue(parcela("RECEBER"));
    await expect(baixar({ pago: 10000, sentido: "SAIDA" })).rejects.toThrow("Saída do banco não recebe conta a receber: lance como ajuste.");
    await expect(baixar({ pago: 10001, sentido: "ENTRADA" })).rejects.toThrow("O valor que entrou passa do que falta receber desta conta.");
    expect(tx.finMovimento.create).not.toHaveBeenCalled();
    await baixar({ pago: 10000, sentido: "ENTRADA" });
    expect(tx.finMovimento.create.mock.calls[0][0].data.valorCentavos).toBe(BigInt(10000));
  });

  it("conta a receber não aprovada não se recebe", async () => {
    tx.finParcela.findFirst.mockResolvedValue({ ...parcela("RECEBER"), titulo: { ...parcela("RECEBER").titulo, etapa: "CANCELADO" } });
    await expect(baixar({ pago: 10000 })).rejects.toThrow('"Aluguel" precisa estar aprovada para ser paga.');
    expect(tx.finMovimento.create).not.toHaveBeenCalled();
  });
});
