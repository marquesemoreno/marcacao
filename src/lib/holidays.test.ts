import { describe, expect, it } from "vitest";
import { isClosedDay } from "./holidays";

describe("isClosedDay", () => {
  it("feriado nacional fecha", () => {
    expect(isClosedDay("2026-11-20")).toBe(true);
  });
  it("dia cadastrado pela clínica fecha", () => {
    expect(isClosedDay("2026-11-09", ["2026-11-09"])).toBe(true);
  });
  it("dia comum abre", () => {
    expect(isClosedDay("2026-11-10", ["2026-11-09"])).toBe(false);
  });
});
