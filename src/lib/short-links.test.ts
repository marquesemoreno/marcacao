import { describe, expect, it } from "vitest";
import { detectAcquisition } from "./acquisition";
import { isLinkPreviewBot, newShortSlug, shortLinkCampaign, shortLinkMessage, shortLinkTarget, SHORT_LINK_SOURCES } from "./short-links";

describe("short links", () => {
  it("código curto: 6 letras sem as que confundem (i, l, o, 0, 1)", () => {
    for (let k = 0; k < 50; k++) expect(newShortSlug()).toMatch(/^[a-hjkmnp-z2-9]{6}$/);
  });

  it("nome da campanha vira código sem acento nem espaço", () => {
    expect(shortLinkCampaign("Bio do Instagram")).toBe("bio-do-instagram");
    expect(shortLinkCampaign("  Panfleto — Vasectomia!  ")).toBe("panfleto-vasectomia");
    expect(shortLinkCampaign("")).toBe("");
  });

  it("mensagem pré-preenchida termina com o código que o webhook já lê", () => {
    expect(shortLinkMessage("ig", "bio")).toBe("Olá! Vim pelo Instagram e quero agendar. #ig-bio");
    expect(shortLinkMessage("gmn", "")).toBe("Olá! Vim pelo Google e quero agendar. #gmn");
  });

  it("o código da mensagem dá o canal e a campanha certos na 1ª mensagem", () => {
    for (const s of SHORT_LINK_SOURCES) {
      const r = detectAcquisition({ text: shortLinkMessage(s.code, "teste-link") }, []);
      expect(r.channel).toBe(s.channel);
      expect(r.detail).toBe("teste link");
    }
  });

  it("destino é o wa.me da clínica com a mensagem", () => {
    expect(shortLinkTarget("(77) 99999-0000", "site", "home")).toBe(
      `https://wa.me/5577999990000?text=${encodeURIComponent("Olá! Vim pelo site e quero agendar. #site-home")}`,
    );
  });

  it("prévia de link (WhatsApp, Facebook, robôs) não conta clique", () => {
    expect(isLinkPreviewBot("WhatsApp/2.23.20.0 A")).toBe(true);
    expect(isLinkPreviewBot("facebookexternalhit/1.1")).toBe(true);
    expect(isLinkPreviewBot("Mozilla/5.0 (compatible; Googlebot/2.1)")).toBe(true);
    expect(isLinkPreviewBot("TelegramBot (like TwitterBot)")).toBe(true);
    expect(isLinkPreviewBot(null)).toBe(true);
    expect(isLinkPreviewBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 300.0")).toBe(false);
  });
});

describe("shortLinkDetail", () => {
  it("é igual ao detalhe que a 1ª mensagem grava", async () => {
    const { shortLinkDetail } = await import("./short-links");
    expect(detectAcquisition({ text: shortLinkMessage("gmn", "cartaz-recepcao") }, []).detail).toBe(shortLinkDetail("cartaz-recepcao"));
  });
});
