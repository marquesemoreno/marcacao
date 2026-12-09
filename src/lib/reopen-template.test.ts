import { describe, expect, it } from "vitest";
import { reopenTemplateParam, reopenTemplateText, whatsappWindowOpen } from "./reopen-template";

describe("reopenTemplateParam", () => {
  it("usa o primeiro nome, com só a inicial maiúscula", () => {
    expect(reopenTemplateParam("MARIA DA SILVA")).toBe("Maria");
    expect(reopenTemplateParam("  joão  pedro")).toBe("João");
  });
  it("sem nome de verdade (vazio, telefone, apelido do WhatsApp com número) cai no genérico", () => {
    expect(reopenTemplateParam("")).toBe("tudo bem");
    expect(reopenTemplateParam(null)).toBe("tudo bem");
    expect(reopenTemplateParam("5577999998888")).toBe("tudo bem");
    expect(reopenTemplateParam("+55 77 9999-8888")).toBe("tudo bem");
  });
});

describe("reopenTemplateText", () => {
  it("é o texto do modelo retomar_conversa com o nome no lugar de {{1}}", () => {
    expect(reopenTemplateText("Maria")).toBe(
      "Olá, Maria! Aqui é da recepção. Podemos continuar o seu atendimento? É só responder esta mensagem."
    );
  });
});

describe("whatsappWindowOpen", () => {
  const now = new Date("2026-12-09T15:00:00Z");
  it("aberta até 24 h depois da última mensagem do paciente", () => {
    expect(whatsappWindowOpen(new Date("2026-12-08T15:00:00Z"), now)).toBe(true);
    expect(whatsappWindowOpen(new Date("2026-12-08T14:59:00Z"), now)).toBe(false);
  });
  it("paciente nunca escreveu: fechada", () => {
    expect(whatsappWindowOpen(null, now)).toBe(false);
  });
});
