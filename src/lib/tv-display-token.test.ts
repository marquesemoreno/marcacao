import { describe, expect, it } from "vitest";
import { displayTokenFor } from "./tv-display-token";

describe("displayTokenFor (link de TV, totem e QR recuperável sem guardar no banco)", () => {
  it("mesmo id e segredo dão o mesmo endereço", () => {
    expect(displayTokenFor("abc", "s1")).toBe(displayTokenFor("abc", "s1"));
  });
  it("muda com o id e com o segredo", () => {
    expect(displayTokenFor("abc", "s1")).not.toBe(displayTokenFor("abd", "s1"));
    expect(displayTokenFor("abc", "s1")).not.toBe(displayTokenFor("abc", "s2"));
  });
  it("passa no formato aceito pelo resolveTvDisplay", () => {
    expect(displayTokenFor("abc", "s1")).toMatch(/^[A-Za-z0-9_-]{20,100}$/);
  });
  it("sem segredo não gera", () => {
    expect(() => displayTokenFor("abc", "")).toThrow();
  });
  it("QR já impresso continua com o mesmo endereço (derivação de 15/12)", async () => {
    const { createHmac } = await import("crypto");
    expect(displayTokenFor("abc", "s1")).toBe(createHmac("sha256", "s1").update("tv-qr:abc").digest("base64url"));
  });
});
