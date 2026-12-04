import { describe, expect, it } from "vitest";
import { previewSiteSchema, renderPreviewSite, siteSlug, type PreviewSiteData } from "./preview-site";

const base: PreviewSiteData = previewSiteSchema.parse({
  nome: "Clínica Sorriso",
  oQueFaz: "Odontologia",
  cidade: "Vitória da Conquista",
  whatsapp: "77988881111",
  cor: "#0E7490",
  titulo: "Seu sorriso cuidado de perto",
  subtitulo: "Atendimento odontológico no Centro.",
  servicos: [{ titulo: "Limpeza", desc: "Consulta de rotina." }],
  avaliacoes: [{ texto: "Ótimo <b>atendimento</b>", autor: "Ana P." }],
  fotos: ["https://img/1.jpg"],
  nota: "4,9",
  nAvaliacoes: "42",
});

describe("previewSiteSchema", () => {
  it("normaliza o WhatsApp com 55 e recusa cor inválida", () => {
    expect(base.whatsapp).toBe("5577988881111");
    expect(previewSiteSchema.safeParse({ ...base, cor: "red;}" }).success).toBe(false);
  });

  it("só aceita foto https", () => {
    expect(previewSiteSchema.safeParse({ ...base, fotos: ["javascript:alert(1)"] }).success).toBe(false);
  });
});

describe("renderPreviewSite", () => {
  const html = renderPreviewSite(base, "TIVDC");

  it("é uma prévia: noindex e selo", () => {
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(html).toMatch(/Prévia/);
    expect(html).toContain("TIVDC");
  });

  it("escapa o texto (avaliação vem do Google)", () => {
    expect(html).toContain("Ótimo &lt;b&gt;atendimento&lt;/b&gt;");
    expect(html).not.toContain("<b>atendimento</b>");
  });

  it("botão do WhatsApp com o número e a mensagem", () => {
    expect(html).toContain("https://wa.me/5577988881111?text=");
  });

  it("seção sem dado some", () => {
    expect(renderPreviewSite({ ...base, avaliacoes: [] }, "TIVDC")).not.toContain('id="avaliacoes"');
  });
});

describe("siteSlug", () => {
  it("vira texto de link", () => {
    expect(siteSlug("Clínica Sorriso & Cia")).toBe("clinica-sorriso-cia");
  });
});
