import { describe, it, expect } from "vitest";
import {
  matchRealizations,
  countClinicalFunnel,
  samePatientPhone,
  parseIndicationInput,
  visitKindFromProcedure,
  toAgendaVisit,
  detectionWindow,
  canDeleteIndication,
  indicationMessage,
  type OpenIndication,
  type AgendaVisit,
} from "./clinical-indication";

const ind = (o: Partial<OpenIndication> = {}): OpenIndication => ({
  id: "i1",
  kind: "EXAME",
  phone: "5571999990000",
  createdDay: "2026-12-01",
  sourceKey: "BRIDGE:100",
  ...o,
});
const visit = (o: Partial<AgendaVisit> = {}): AgendaVisit => ({
  key: "BRIDGE:200",
  phone: "5571999990000",
  date: "2026-12-05",
  kind: "EXAME",
  status: "CONFIRMED",
  ...o,
});

describe("samePatientPhone", () => {
  it("ignora máscara, o 55 e o 9º dígito", () => {
    expect(samePatientPhone("(71) 99999-0000", "557199990000")).toBe(true);
    expect(samePatientPhone("5571999990000", "5571999990001")).toBe(false);
    expect(samePatientPhone(null, "5571999990000")).toBe(false);
    expect(samePatientPhone("123", "123")).toBe(false);
  });
});

describe("matchRealizations", () => {
  const today = "2026-12-09";

  it("exame feito depois da consulta fecha a indicação", () => {
    expect(matchRealizations([ind()], [visit()], today)).toEqual(["i1"]);
  });

  it("procedimento também fecha; cirurgia nunca fecha sozinha", () => {
    expect(matchRealizations([ind({ kind: "PROCEDIMENTO" })], [visit()], today)).toEqual(["i1"]);
    expect(matchRealizations([ind({ kind: "CIRURGIA" })], [visit()], today)).toEqual([]);
  });

  it("consulta ou retorno na volta não contam", () => {
    expect(matchRealizations([ind()], [visit({ kind: "CONSULTA" }), visit({ kind: "RETORNO" })], today)).toEqual([]);
  });

  it("o próprio atendimento de origem não conta, mas outro no mesmo dia conta", () => {
    expect(matchRealizations([ind()], [visit({ key: "BRIDGE:100", date: "2026-12-01" })], today)).toEqual([]);
    expect(matchRealizations([ind()], [visit({ date: "2026-12-01" })], today)).toEqual(["i1"]);
  });

  it("antes da indicação, no futuro, cancelado ou faltou: não conta", () => {
    const vs = [
      visit({ date: "2026-11-30" }),
      visit({ date: "2026-12-10" }),
      visit({ status: "CANCELLED" }),
      visit({ status: "NO_SHOW" }),
      visit({ status: "RESCHEDULE" }),
    ];
    expect(matchRealizations([ind()], vs, today)).toEqual([]);
  });

  it("outro paciente ou paciente sem telefone: não fecha", () => {
    expect(matchRealizations([ind()], [visit({ phone: "5571888880000" })], today)).toEqual([]);
    expect(matchRealizations([ind({ phone: null })], [visit({ phone: null })], today)).toEqual([]);
  });

  it("uma volta fecha todas as indicações abertas de exame/procedimento do paciente", () => {
    const r = matchRealizations([ind(), ind({ id: "i2", kind: "PROCEDIMENTO" }), ind({ id: "i3", kind: "CIRURGIA" })], [visit()], today);
    expect(r.sort()).toEqual(["i1", "i2"]);
  });
});

describe("countClinicalFunnel", () => {
  const today = "2026-12-09";
  const row = (o: Partial<Parameters<typeof countClinicalFunnel>[0]["indications"][number]> = {}) => ({
    sourceKey: "BRIDGE:1",
    status: "ABERTA" as const,
    createdDay: "2026-12-01",
    valueCentavos: null as number | null,
    ...o,
  });

  it("conta por consulta: com indicação e com algo realizado", () => {
    const r = countClinicalFunnel({
      consultasAtendidas: 40,
      today,
      indications: [
        row({ sourceKey: "A", status: "REALIZADA" }),
        row({ sourceKey: "A" }),
        row({ sourceKey: "B" }),
        row({ sourceKey: "C", status: "DESISTIU" }),
      ],
    });
    expect(r).toMatchObject({ consultas: 40, comIndicacao: 3, comRealizada: 1 });
  });

  it("abertas há 30 dias ou mais: quantidade e soma só do valor informado", () => {
    const r = countClinicalFunnel({
      consultasAtendidas: 10,
      today,
      indications: [
        row({ createdDay: "2026-11-09", valueCentavos: 100_000 }),
        row({ createdDay: "2026-11-01" }),
        row({ createdDay: "2026-11-10", valueCentavos: 999 }), // 29 dias: ainda não
        row({ createdDay: "2026-10-01", status: "REALIZADA", valueCentavos: 5 }),
      ],
    });
    expect(r.abertas30).toEqual({ quantidade: 2, valorCentavos: 100_000, comValor: 1 });
  });

  it("sem valor informado em nenhuma: valor null", () => {
    const r = countClinicalFunnel({ consultasAtendidas: 1, today, indications: [row({ createdDay: "2026-10-01" })] });
    expect(r.abertas30).toEqual({ quantidade: 1, valorCentavos: null, comValor: 0 });
  });
});

describe("parseIndicationInput", () => {
  it("aceita tipos válidos sem repetir, descrição aparada e valor em reais", () => {
    expect(parseIndicationInput({ kinds: ["EXAME", "CIRURGIA", "EXAME"], description: "  Ressonância  ", value: "1.250,50" })).toEqual({
      kinds: ["EXAME", "CIRURGIA"],
      description: "Ressonância",
      valueCentavos: 125_050,
    });
  });
  it("descrição e valor vazios viram null", () => {
    expect(parseIndicationInput({ kinds: ["PROCEDIMENTO"], description: " ", value: "" })).toEqual({ kinds: ["PROCEDIMENTO"], description: null, valueCentavos: null });
  });
  it("recusa sem tipo, tipo inventado, descrição longa e valor inválido", () => {
    expect(() => parseIndicationInput({ kinds: [], description: "", value: "" })).toThrow(/Escolha/);
    expect(() => parseIndicationInput({ kinds: ["CONSULTA"], description: "", value: "" })).toThrow();
    expect(() => parseIndicationInput({ kinds: ["EXAME"], description: "x".repeat(201), value: "" })).toThrow(/200/);
    expect(() => parseIndicationInput({ kinds: ["EXAME"], description: "", value: "abc" })).toThrow();
    expect(() => parseIndicationInput({ kinds: ["EXAME"], description: "", value: "-5" })).toThrow();
  });
});

describe("visitKindFromProcedure", () => {
  it("consulta e retorno não fecham indicação; o resto é exame/procedimento", () => {
    expect(visitKindFromProcedure("Consulta Ginecológica")).toBe("CONSULTA");
    expect(visitKindFromProcedure("RETORNO DE CONSULTA")).toBe("RETORNO");
    expect(visitKindFromProcedure("Ultrassom de Abdome Total")).toBe("EXAME");
    expect(visitKindFromProcedure("Vasectomia")).toBe("EXAME");
  });
  it("sem procedimento conta como consulta (não fecha sozinho)", () => {
    expect(visitKindFromProcedure(null)).toBe("CONSULTA");
    expect(visitKindFromProcedure("  ")).toBe("CONSULTA");
  });
});

describe("toAgendaVisit", () => {
  it("usa a mesma chave da anotação (ORIGEM:id) para não fechar com a própria consulta", () => {
    const v = toAgendaVisit({ source: "LOCAL", externalId: "abc", phone: "77 99999-8888", date: "2026-12-09", procedure: "Ressonância", status: "COMPLETED" });
    expect(v).toEqual({ key: "LOCAL:abc", phone: "77 99999-8888", date: "2026-12-09", kind: "EXAME", status: "COMPLETED" });
  });
});

describe("detectionWindow", () => {
  it("começa na indicação aberta mais antiga", () => {
    expect(detectionWindow("2026-12-01", "2026-12-09")).toEqual({ from: "2026-12-01", to: "2026-12-09" });
  });
  it("não passa de 42 dias para trás (teto da agenda)", () => {
    expect(detectionWindow("2026-08-01", "2026-12-09")).toEqual({ from: "2026-10-29", to: "2026-12-09" });
  });
});

describe("canDeleteIndication", () => {
  it("só no mesmo dia da anotação, por data de Brasília", () => {
    // 09/12 23:30 em Brasília = 10/12 02:30 UTC
    expect(canDeleteIndication(new Date("2026-12-10T02:30:00Z"), "2026-12-09")).toBe(true);
    expect(canDeleteIndication(new Date("2026-12-10T02:30:00Z"), "2026-12-10")).toBe(false);
  });
});

describe("indicationMessage", () => {
  it("chama pelo primeiro nome e fala do tipo, sem a descrição (dado de saúde)", () => {
    const m = indicationMessage("camila ribeiro", "EXAME");
    expect(m).toContain("Camila");
    expect(m).toContain("exame");
    expect(m).not.toContain("ribeiro");
  });
});
