import { describe, expect, it } from "vitest";
import { classifyCloudFailure, parseCloudErrorCode } from "./cloud-delivery-failure";

describe("parseCloudErrorCode", () => {
  it("lê o código do começo do texto de erro do webhook", () => {
    expect(parseCloudErrorCode("131042 Message failed to send because your WhatsApp Business account has unsettled payments.")).toBe(131042);
    expect(parseCloudErrorCode("131026 Message Undeliverable.")).toBe(131026);
  });
  it("sem código: null", () => {
    expect(parseCloudErrorCode(undefined)).toBeNull();
    expect(parseCloudErrorCode("erro qualquer")).toBeNull();
  });
});

describe("classifyCloudFailure", () => {
  it("pagamento pendente é problema da CONTA: volta pra fila e pausa a clínica", () => {
    const c = classifyCloudFailure(131042);
    expect(c.scope).toBe("account");
    expect(c.retry).toBe(true);
    expect(c.label).toMatch(/pagamento/i);
  });

  it.each([131031, 131048, 368])("%i também é da conta (bloqueio/limite)", (code) => {
    expect(classifyCloudFailure(code)).toMatchObject({ scope: "account", retry: true });
  });

  it.each([
    [131026, /sem WhatsApp/i],
    [131049, /cansar|engajamento/i],
    [131047, /24 h/],
    [130472, /experimento|teste/i],
  ])("%i é do número: falha sem tentar de novo", (code, label) => {
    const c = classifyCloudFailure(code);
    expect(c).toMatchObject({ scope: "recipient", retry: false });
    expect(c.label).toMatch(label);
  });

  it("código desconhecido: falha do número, com o código no motivo", () => {
    expect(classifyCloudFailure(999)).toMatchObject({ scope: "recipient", retry: false });
    expect(classifyCloudFailure(999).label).toContain("999");
    expect(classifyCloudFailure(null).label).toMatch(/não entregou/i);
  });
});
