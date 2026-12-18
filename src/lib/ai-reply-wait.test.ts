import { describe, expect, it } from "vitest";
import { shouldAiReplyAfterWait } from "./ai-reply-wait";

describe("shouldAiReplyAfterWait", () => {
  it("responde quando esta ainda é a última mensagem do paciente e a IA segue ligada", () => {
    expect(shouldAiReplyAfterWait({ keyId: "K2", latestKeyId: "K2", aiEnabled: true })).toBe(true);
  });

  it("não responde quando o paciente mandou outra mensagem durante a espera (a última responde por todas)", () => {
    expect(shouldAiReplyAfterWait({ keyId: "K1", latestKeyId: "K2", aiEnabled: true })).toBe(false);
  });

  it("não responde quando a recepção respondeu pelo celular durante a espera (a última é a dela)", () => {
    expect(shouldAiReplyAfterWait({ keyId: "K2", latestKeyId: null, aiEnabled: true })).toBe(false);
  });

  it("não responde quando a recepção assumiu (ou a IA escalou) durante a espera", () => {
    expect(shouldAiReplyAfterWait({ keyId: "K2", latestKeyId: "K2", aiEnabled: false })).toBe(false);
  });

  it("sem id da mensagem, responde como antes (não dá para saber se veio outra)", () => {
    expect(shouldAiReplyAfterWait({ keyId: null, latestKeyId: "K2", aiEnabled: true })).toBe(true);
  });
});
