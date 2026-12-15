import { describe, expect, it } from "vitest";
import { qrTokenFor } from "./tv-qr-token";

describe("qrTokenFor (QR da recepção reimprimível sem guardar o link)", () => {
  it("mesmo id e segredo dão o mesmo endereço", () => {
    expect(qrTokenFor("abc", "s1")).toBe(qrTokenFor("abc", "s1"));
  });
  it("muda com o id e com o segredo", () => {
    expect(qrTokenFor("abc", "s1")).not.toBe(qrTokenFor("abd", "s1"));
    expect(qrTokenFor("abc", "s1")).not.toBe(qrTokenFor("abc", "s2"));
  });
  it("passa no formato aceito pelo resolveTvDisplay", () => {
    expect(qrTokenFor("abc", "s1")).toMatch(/^[A-Za-z0-9_-]{20,100}$/);
  });
  it("sem segredo não gera", () => {
    expect(() => qrTokenFor("abc", "")).toThrow();
  });
});
