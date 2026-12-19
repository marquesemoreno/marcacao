import { describe, expect, it } from "vitest";
import { activeTvAlert, doctorKey, isFreshCall, mergeCallHistory, pushCallHistory, resolveRoom, tvDisplayName, tvSpokenName, tvSpokenText, tvSyncDelayMs } from "./tv-call";

describe("tvDisplayName (o que aparece na TV — LGPD: primeiro nome + inicial)", () => {
  it("primeiro nome e inicial do último sobrenome", () => {
    expect(tvDisplayName("LUCAS MARQUES MORENO")).toBe("Lucas M.");
    expect(tvDisplayName("maria da silva")).toBe("Maria S.");
  });
  it("nome único fica como está; vazio vira 'Paciente'", () => {
    expect(tvDisplayName("Joana")).toBe("Joana");
    expect(tvDisplayName("   ")).toBe("Paciente");
  });
});

describe("tvSpokenName (o que a voz fala: primeiro + último nome)", () => {
  it("pula partículas no fim", () => {
    expect(tvSpokenName("LUCAS MARQUES MORENO")).toBe("Lucas Moreno");
    expect(tvSpokenName("Ana Maria dos")).toBe("Ana Maria");
    expect(tvSpokenName("Joana")).toBe("Joana");
  });
});

describe("tvSpokenText", () => {
  it("consultório: 'ao'", () => {
    expect(tvSpokenText({ spokenName: "Lucas Moreno", room: "Consultório 03" })).toBe("Paciente Lucas Moreno, favor dirigir-se ao Consultório 03.");
  });
  it("sala: 'à'", () => {
    expect(tvSpokenText({ spokenName: "Ana", room: "Sala 2" })).toBe("Paciente Ana, favor dirigir-se à Sala 2.");
  });
  it("sem sala: recepção", () => {
    expect(tvSpokenText({ spokenName: "Ana", room: null })).toBe("Paciente Ana, favor dirigir-se à recepção.");
  });
  it("senha do totem: fala a senha, não o nome", () => {
    expect(tvSpokenText({ spokenName: "Ana", room: "Guichê 1", ticketCode: "P012" })).toBe("Senha preferencial P, 12, favor dirigir-se ao Guichê 1.");
  });
});

describe("doctorKey / resolveRoom", () => {
  it("normaliza o nome do médico (caixa, acento, espaços)", () => {
    expect(doctorKey("  Dr. NÍLTON  Coutinho ")).toBe("dr. nilton coutinho");
  });
  it("troca na hora > sala fixa do médico > nenhuma", () => {
    const rooms = new Map([["nilton coutinho", "Consultório 03"]]);
    expect(resolveRoom(rooms, "NILTON COUTINHO", null)).toBe("Consultório 03");
    expect(resolveRoom(rooms, "Nilton Coutinho", " Sala 5 ")).toBe("Sala 5");
    expect(resolveRoom(rooms, "Outro", null)).toBeNull();
    expect(resolveRoom(rooms, null, null)).toBeNull();
  });
});

describe("pushCallHistory", () => {
  const c = (id: string) => ({ id });
  it("mais recente primeiro, sem repetir id, no máximo 5", () => {
    let h: { id: string }[] = [];
    for (const id of ["1", "2", "3", "4", "5", "6"]) h = pushCallHistory(h, c(id));
    expect(h.map((x) => x.id)).toEqual(["6", "5", "4", "3", "2"]);
    expect(pushCallHistory(h, c("4")).map((x) => x.id)).toEqual(["4", "6", "5", "3", "2"]);
  });
});

describe("volta de uma queda de internet", () => {
  const now = "2026-12-18T12:00:00.000Z";
  const call = (id: string, calledAt: string) => ({ id, calledAt });
  it("só anuncia chamada de até 2 min, pela hora do servidor", () => {
    expect(isFreshCall(call("a", "2026-12-18T11:58:00.000Z"), now)).toBe(true);
    expect(isFreshCall(call("a", "2026-12-18T11:57:59.000Z"), now)).toBe(false);
  });
  it("as antigas entram no histórico pela hora, sem passar na frente da atual", () => {
    const list = [call("atual", "2026-12-18T11:59:00.000Z"), call("velha", "2026-12-18T11:00:00.000Z")];
    const merged = mergeCallHistory(list, [call("perdida", "2026-12-18T11:30:00.000Z"), call("velha", "2026-12-18T11:00:00.000Z")]);
    expect(merged.map((c) => c.id)).toEqual(["atual", "perdida", "velha"]);
  });
  it("tenta de novo com espera crescente até 60 s", () => {
    expect([0, 1, 2, 3, 4, 5, 50].map(tvSyncDelayMs)).toEqual([20_000, 5_000, 10_000, 20_000, 40_000, 60_000, 60_000]);
  });
});

describe("activeTvAlert", () => {
  const row = { id: "r", source: "Atraso de 30 min", durationSec: 60, createdAt: new Date("2026-12-18T12:00:00Z") };
  it("fica no ar só pelo tempo escolhido", () => {
    expect(activeTvAlert(row, new Date("2026-12-18T12:00:20Z"))).toEqual({ id: "r", text: "Atraso de 30 min", remainingMs: 40_000 });
    expect(activeTvAlert(row, new Date("2026-12-18T12:01:00Z"))).toBeNull();
    expect(activeTvAlert(null, new Date())).toBeNull();
  });
});
