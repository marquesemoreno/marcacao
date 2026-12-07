import { describe, expect, it } from "vitest";
import { contaParaReceber } from "./receber";

describe("contaParaReceber (2e-1)", () => {
  const erp = ["1.1", "1.3"];
  it("aceita receita, resultado financeiro e não operacional fora do ERP", () => {
    expect(contaParaReceber({ codigo: "1.7", grupoDre: "RECEITA_BRUTA" }, erp)).toEqual({ ok: true });
    expect(contaParaReceber({ codigo: "5.5", grupoDre: "RESULTADO_FINANCEIRO" }, erp)).toEqual({ ok: true });
    expect(contaParaReceber({ codigo: "7.4", grupoDre: "NAO_OPERACIONAL" }, erp)).toEqual({ ok: true });
  });
  it("recusa conta de despesa", () => {
    expect(contaParaReceber({ codigo: "4.2.01", grupoDre: "DESPESA_OCUPACAO" }, erp)).toEqual({ ok: false, erro: "Conta a receber só em conta de receita (grupos 1, 5 ou 7 do plano)." });
  });
  it("recusa conta que já recebe do ERP, inclusive filha de conta mapeada", () => {
    const erro = { ok: false, erro: "Esta receita já vem do sistema da clínica (ERP): lançar aqui contaria em dobro." };
    expect(contaParaReceber({ codigo: "1.1", grupoDre: "RECEITA_BRUTA" }, erp)).toEqual(erro);
    expect(contaParaReceber({ codigo: "1.3.02", grupoDre: "RECEITA_BRUTA" }, erp)).toEqual(erro);
    expect(contaParaReceber({ codigo: "1.10", grupoDre: "RECEITA_BRUTA" }, erp)).toEqual({ ok: true });
  });
});
