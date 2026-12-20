import { describe, expect, it } from "vitest";
import { conferirTransferencia, type ContaTransferencia } from "./transferencia";

const conta = (o: Partial<ContaTransferencia> = {}): ContaTransferencia => ({ id: "itau", apelido: "Itaú", tipo: "CORRENTE", ativo: true, saldoInicialData: "2026-12-01", ...o });
const caixa = conta({ id: "cx", apelido: "Caixinha", tipo: "CAIXA_FISICO" });
const t = (o: Partial<Parameters<typeof conferirTransferencia>[0]> = {}) => conferirTransferencia({ de: conta(), para: caixa, valorCentavos: 20_000, data: "2026-12-10", hoje: "2026-12-20", ...o });

describe("conferirTransferencia", () => {
  it("aceita entre duas contas ativas da empresa, inclusive hoje e no dia do saldo inicial", () => {
    expect(t()).toBeNull();
    expect(t({ data: "2026-12-20" })).toBeNull();
    expect(t({ data: "2026-12-01" })).toBeNull();
  });
  it("recusa conta que não veio do banco (outra empresa) ou desativada, dos dois lados", () => {
    expect(t({ de: null })).toMatch(/não encontrada/);
    expect(t({ para: null })).toMatch(/não encontrada/);
    expect(t({ para: conta({ id: "x", apelido: "Velha", ativo: false }) })).toMatch(/Velha.*desativada/);
  });
  it("recusa origem igual ao destino", () => {
    expect(t({ para: conta() })).toMatch(/diferentes/);
  });
  it("recusa cartão e Banco a identificar, dos dois lados", () => {
    expect(t({ para: conta({ id: "c", tipo: "CARTAO_CREDITO" }) })).toMatch(/fatura/);
    expect(t({ de: conta({ id: "c", tipo: "CARTAO_CREDITO" }) })).toMatch(/fatura/);
    expect(t({ de: conta({ id: "e", tipo: "ESPERA" }) })).toMatch(/Banco a identificar/);
  });
  it.each([0, -1, 1.5, NaN])("recusa o valor %s", (valorCentavos) => {
    expect(t({ valorCentavos })).toMatch(/valor/i);
  });
  it("recusa data inválida, futura ou anterior ao saldo inicial de qualquer uma das contas", () => {
    expect(t({ data: "2026-02-30" })).toMatch(/Data/);
    expect(t({ data: "2026-12-21" })).toMatch(/futuro/);
    expect(t({ data: "2026-11-30" })).toMatch(/saldo inicial/);
    expect(t({ para: { ...caixa, saldoInicialData: "2026-12-15" } })).toMatch(/Caixinha.*15\/12\/2026/);
  });
});
