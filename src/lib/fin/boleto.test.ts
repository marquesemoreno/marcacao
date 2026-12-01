import { describe, expect, it } from "vitest";
import { acharLinhaDigitavel, lerBoleto, vencimentoDoFator } from "./boleto";

// Exemplo público do Banco do Brasil, usado nas bibliotecas de boleto: R$ 1,00, fator 3737.
const BB = "00190500954014481606906809350314337370000000100";
// Conta de consumo (arrecadação, começa com 8), exemplo público.
const ARREC = "836200000005667800481000180975657313001589636081";

describe("lerBoleto — bancário (47 dígitos)", () => {
  it("lê banco, valor e vencimento e confere os dígitos", () => {
    const b = lerBoleto(BB, "2007-12-01");
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    expect(b.tipo).toBe("BANCARIO");
    expect(b.banco).toBe("001");
    expect(b.valorCentavos).toBe(100);
    expect(b.vencimento).toBe("2007-12-31");
    expect(b.codigoBarras).toHaveLength(44);
    expect(b.linha).toBe(BB);
  });

  it("aceita pontos e espaços como vem impresso", () => {
    const b = lerBoleto("00190.50095 40144.816069 06809.350314 3 37370000000100", "2007-12-01");
    expect(b.ok && b.linha).toBe(BB);
  });

  it("recusa um dígito trocado (dígito do campo ou geral)", () => {
    const trocado = BB.slice(0, 5) + ((Number(BB[5]) + 1) % 10) + BB.slice(6);
    const r = lerBoleto(trocado);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/dígito/i);
  });

  it("aceita o código de barras de 44 dígitos (leitor) e devolve a linha", () => {
    const b = lerBoleto(BB, "2007-12-01");
    if (!b.ok) throw new Error("exemplo inválido");
    const c = lerBoleto(b.codigoBarras, "2007-12-01");
    expect(c.ok && c.linha).toBe(BB);
  });

  it("tamanho errado explica o que falta", () => {
    const r = lerBoleto("123");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/47|48|44/);
  });
});

describe("fator de vencimento (reinício em 22/02/2025)", () => {
  it("ciclo antigo: base 07/10/1997", () => {
    expect(vencimentoDoFator(1000, "2000-07-01")).toBe("2000-07-03");
    expect(vencimentoDoFator(9999, "2025-02-01")).toBe("2025-02-21");
  });
  it("ciclo novo: 1000 = 22/02/2025, escolhido pela data de hoje", () => {
    expect(vencimentoDoFator(1000, "2025-02-20")).toBe("2025-02-22");
    expect(vencimentoDoFator(1100, "2026-12-01")).toBe("2025-06-02");
    expect(vencimentoDoFator(1647, "2026-12-01")).toBe("2026-12-01");
  });
  it("fator 0000 = boleto sem vencimento", () => {
    expect(vencimentoDoFator(0, "2026-12-01")).toBeNull();
  });
});

describe("lerBoleto — arrecadação (48 dígitos)", () => {
  it("lê o valor e não inventa vencimento", () => {
    const b = lerBoleto(ARREC);
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    expect(b.tipo).toBe("ARRECADACAO");
    expect(b.valorCentavos).toBe(6678);
    expect(b.vencimento).toBeNull();
    expect(b.codigoBarras).toHaveLength(44);
  });
  it("recusa bloco com dígito errado", () => {
    const trocado = ARREC.slice(0, 11) + ((Number(ARREC[11]) + 1) % 10) + ARREC.slice(12);
    expect(lerBoleto(trocado).ok).toBe(false);
  });
});

describe("acharLinhaDigitavel — no meio do texto lido da foto ou do PDF", () => {
  it("acha a linha válida e ignora números que não fecham", () => {
    const texto = `Beneficiário: Energia SA  CNPJ 12.345.678/0001-90
      Nosso número 123456789012345678901234567890123456789012345 (não é linha)
      00190.50095 40144.816069 06809.350314 3 37370000000100
      Vencimento 31/12/2007`;
    expect(acharLinhaDigitavel(texto, "2007-12-01")?.linha).toBe(BB);
  });
  it("acha conta de consumo quebrada em blocos", () => {
    expect(acharLinhaDigitavel("Cód.: 83620000000-5 66780048100-0 18097565731-3 00158963608-1")?.linha).toBe(ARREC);
  });
  it("nada válido → null", () => {
    expect(acharLinhaDigitavel("sem boleto aqui 12345")).toBeNull();
  });
});
