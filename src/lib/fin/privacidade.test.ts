import { describe, expect, it } from "vitest";
import { CHAVE_PRIVACIDADE, gravarPrivacidade, lerPrivacidade, SELETOR_VALORES } from "./privacidade";

describe("modo privacidade", () => {
  it("começa desligado e só liga com o valor gravado", () => {
    expect(lerPrivacidade(null)).toBe(false);
    expect(lerPrivacidade("")).toBe(false);
    expect(lerPrivacidade("0")).toBe(false);
    expect(lerPrivacidade("lixo")).toBe(false);
    expect(lerPrivacidade("1")).toBe(true);
  });
  it("ida e volta", () => {
    expect(lerPrivacidade(gravarPrivacidade(true))).toBe(true);
    expect(lerPrivacidade(gravarPrivacidade(false))).toBe(false);
  });
  it("chave própria do financeiro e seletor dos valores", () => {
    expect(CHAVE_PRIVACIDADE).toBe("fin.privacidade");
    expect(SELETOR_VALORES).toContain("[data-valor]");
    expect(SELETOR_VALORES).toContain(".tabular-nums");
  });
});
