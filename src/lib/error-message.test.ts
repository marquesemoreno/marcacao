import { describe, expect, it } from "vitest";
import { errorMessage } from "./error-message";

const FALLBACK = "Não foi possível salvar.";

describe("errorMessage", () => {
  it("mostra o aviso em português que o código lançou", () => {
    expect(errorMessage(new Error("Informe o guichê."), FALLBACK)).toBe("Informe o guichê.");
  });
  it.each([
    "An error occurred in the Server Components render. The specific message is omitted in production builds to avoid leaking sensitive details.",
    "An unexpected response was received from the server.",
    'Server Action "abc123" was not found on the server. \nRead more: https://nextjs.org/docs/messages/failed-to-find-server-action',
  ])("troca o texto técnico do Next pela frase da tela: %s", (text) => {
    expect(errorMessage(new Error(text), FALLBACK)).toBe(FALLBACK);
  });
  it("troca erro de rede e de código do navegador", () => {
    expect(errorMessage(new TypeError("Failed to fetch"), FALLBACK)).toBe(FALLBACK);
  });
  it("usa a frase da tela quando não há texto ou não é Error", () => {
    expect(errorMessage(new Error(""), FALLBACK)).toBe(FALLBACK);
    expect(errorMessage("x", FALLBACK)).toBe(FALLBACK);
  });
});
