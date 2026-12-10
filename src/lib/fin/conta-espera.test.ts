import { describe, expect, it } from "vitest";
import { APELIDO_ESPERA, chaveIdentificacao, haQuanto, pendenciasEspera, resolucaoValida } from "./conta-espera";

// Na conta de espera, a saída sem dono do banco (−100) entra como +100; a entrada sem dono (+300), como −300.
const movs = [
  { id: "a", tipo: "TRANSFERENCIA", valorCentavos: 10_000, origemId: null, data: "2026-11-20", descricao: "PIX ENVIADO FULANO", estornado: false },
  { id: "b", tipo: "TRANSFERENCIA", valorCentavos: -30_000, origemId: null, data: "2026-11-25", descricao: "TED RECEBIDA", estornado: false },
  { id: "c", tipo: "TRANSFERENCIA", valorCentavos: 5_000, origemId: null, data: "2026-11-28", descricao: "DEB SEM NOME", estornado: false },
  // "c" foi identificada: pagou uma conta pela própria conta de espera.
  { id: "r1", tipo: "BAIXA", valorCentavos: -5_000, origemId: "c", data: "2026-12-01", descricao: "Energia", estornado: false },
];

describe("pendenciasEspera", () => {
  it("lista o que ainda não foi identificado, do mais antigo, com o saldo", () => {
    const r = pendenciasEspera(movs, "2026-12-02");
    expect(r.itens.map((i) => i.id)).toEqual(["a", "b"]);
    expect(r.itens[0]).toMatchObject({ sentido: "SAIDA", valorCentavos: 10_000, dias: 12 });
    expect(r.itens[1]).toMatchObject({ sentido: "ENTRADA", valorCentavos: 30_000, dias: 7 });
    expect(r.saldoCentavos).toBe(-20_000);
    expect(r.maisAntigoDias).toBe(12);
  });

  it("resolução estornada volta a pendência", () => {
    const r = pendenciasEspera(movs.map((m) => (m.id === "r1" ? { ...m, estornado: true } : m)), "2026-12-02");
    expect(r.itens.map((i) => i.id)).toEqual(["a", "b", "c"]);
  });

  it("identificada de novo depois do estorno (chave id:2) também resolve", () => {
    const r = pendenciasEspera(
      [...movs.map((m) => (m.id === "r1" ? { ...m, estornado: true } : m)), { id: "r2", tipo: "AJUSTE", valorCentavos: -5_000, origemId: "c:2", data: "2026-12-02", descricao: "Tarifa", estornado: false }],
      "2026-12-02",
    );
    expect(r.itens.map((i) => i.id)).toEqual(["a", "b"]);
  });

  it("chave da próxima identificação", () => {
    expect(chaveIdentificacao("c", 0)).toBe("c");
    expect(chaveIdentificacao("c", 1)).toBe("c:2");
  });

  it("vazio = nada pendente", () => {
    expect(pendenciasEspera([], "2026-12-02")).toEqual({ itens: [], saldoCentavos: 0, maisAntigoDias: null });
  });
});

const PAGAR = (saldoParcelaCentavos: number) => ({ tipo: "CONTA" as const, natureza: "PAGAR" as const, saldoParcelaCentavos });
const RECEBER = (saldoParcelaCentavos: number) => ({ tipo: "CONTA" as const, natureza: "RECEBER" as const, saldoParcelaCentavos });

describe("resolucaoValida", () => {
  it("saída sem dono só se resolve pagando conta (ou ajuste) do mesmo valor", () => {
    expect(resolucaoValida({ sentido: "SAIDA", valorCentavos: 10_000 }, PAGAR(10_000))).toEqual({ ok: true });
    expect(resolucaoValida({ sentido: "SAIDA", valorCentavos: 10_000 }, PAGAR(8_000))).toEqual({ ok: false, erro: "O valor que saiu do banco passa do que falta pagar desta conta." });
    expect(resolucaoValida({ sentido: "SAIDA", valorCentavos: 10_000 }, { tipo: "AJUSTE" })).toEqual({ ok: true });
  });
  it("entrada sem dono não paga conta a pagar", () => {
    expect(resolucaoValida({ sentido: "ENTRADA", valorCentavos: 30_000 }, PAGAR(30_000))).toEqual({ ok: false, erro: "Entrada no banco não paga conta a pagar: lance como ajuste." });
    expect(resolucaoValida({ sentido: "ENTRADA", valorCentavos: 30_000 }, { tipo: "AJUSTE" })).toEqual({ ok: true });
  });
  it("pagamento parcial: o valor do banco cabe no saldo da conta", () => {
    expect(resolucaoValida({ sentido: "SAIDA", valorCentavos: 10_000 }, PAGAR(12_000))).toEqual({ ok: true });
  });
  it("entrada recebe conta a receber, inteira ou em parte, nunca além do que falta", () => {
    expect(resolucaoValida({ sentido: "ENTRADA", valorCentavos: 30_000 }, RECEBER(30_000))).toEqual({ ok: true });
    expect(resolucaoValida({ sentido: "ENTRADA", valorCentavos: 10_000 }, RECEBER(30_000))).toEqual({ ok: true });
    expect(resolucaoValida({ sentido: "ENTRADA", valorCentavos: 30_001 }, RECEBER(30_000))).toEqual({ ok: false, erro: "O valor que entrou passa do que falta receber desta conta." });
  });
  it("saída não recebe conta a receber", () => {
    expect(resolucaoValida({ sentido: "SAIDA", valorCentavos: 30_000 }, RECEBER(30_000))).toEqual({ ok: false, erro: "Saída do banco não recebe conta a receber: lance como ajuste." });
  });
});

it("nome da conta de espera", () => {
  expect(APELIDO_ESPERA).toBe("Banco a identificar");
});

describe("haQuanto", () => {
  it("hoje, ontem em diante no plural certo, e data no futuro sem número negativo", () => {
    expect([haQuanto(-1), haQuanto(0), haQuanto(1), haQuanto(5)]).toEqual(["data futura", "hoje", "há 1 dia", "há 5 dias"]);
  });
});
