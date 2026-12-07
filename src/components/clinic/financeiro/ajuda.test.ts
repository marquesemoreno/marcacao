import { describe, expect, it } from "vitest";
import { AJUDA_FIN } from "./ajuda";
import { SECOES_FIN } from "./secoes";

/** Ajuda "Como funciona" do Financeiro: toda página escrita vem completa. */

// Toda página do menu (e a de aprovar) tem ajuda: aba nova sem texto quebra o CI.
const ESCRITAS = [...SECOES_FIN, "aprovar"] as const;

describe("ajuda do Financeiro", () => {
  it.each(ESCRITAS)("%s tem resumo, botões explicados e regras", (pagina) => {
    const a = AJUDA_FIN[pagina];
    expect(a?.resumo.trim()).toBeTruthy();
    expect(a!.itens.length).toBeGreaterThan(0);
    for (const i of a!.itens) {
      expect(i.nome.trim()).toBeTruthy();
      expect(i.texto.trim()).toBeTruthy();
    }
    for (const r of a!.regras) expect(r.trim()).toBeTruthy();
  });

  it("nenhuma página repete o mesmo botão", () => {
    for (const a of Object.values(AJUDA_FIN)) {
      const nomes = a!.itens.map((i) => i.nome);
      expect(new Set(nomes).size).toBe(nomes.length);
    }
  });
});
