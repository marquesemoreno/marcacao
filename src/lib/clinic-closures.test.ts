import { describe, expect, it } from "vitest";
import { parseClosureInput } from "./clinic-closures";

const today = "2026-12-08";

describe("parseClosureInput", () => {
  it("aceita data e motivo, com espaços aparados", () => {
    expect(parseClosureInput({ date: "2027-02-16", label: "  Carnaval " }, today)).toEqual({ ok: true, date: "2027-02-16", label: "Carnaval" });
  });
  it("motivo é opcional", () => {
    expect(parseClosureInput({ date: "2026-12-24", label: "" }, today)).toEqual({ ok: true, date: "2026-12-24", label: null });
  });
  it("recusa data em formato errado ou que não existe", () => {
    expect(parseClosureInput({ date: "24/12/2026", label: "" }, today).ok).toBe(false);
    expect(parseClosureInput({ date: "2026-02-30", label: "" }, today).ok).toBe(false);
  });
  it("recusa dia que já passou e dia a mais de 2 anos", () => {
    expect(parseClosureInput({ date: "2026-12-07", label: "" }, today).ok).toBe(false);
    expect(parseClosureInput({ date: "2029-01-01", label: "" }, today).ok).toBe(false);
  });
  it("recusa motivo com mais de 60 caracteres", () => {
    expect(parseClosureInput({ date: "2026-12-24", label: "x".repeat(61) }, today).ok).toBe(false);
  });
});
