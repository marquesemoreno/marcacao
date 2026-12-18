import { describe, expect, it } from "vitest";
import {
  buildMarketingMessages,
  checkMedicalAdText,
  googleAdsCsv,
  parseGoogleAds,
  parseMetaAds,
  type ClinicAdProfile,
} from "./marketing-assistant";

const profile: ClinicAdProfile = {
  name: "Clínica Urolaser",
  city: "Vitória da Conquista",
  neighborhood: "Candeias",
  specialties: ["Urologia", "Ultrassonografia"],
  technicalDirector: "Dr. Ricardo Lima — CRM-BA 12345",
};

describe("checkMedicalAdText (publicidade médica)", () => {
  it("deixa passar texto informativo", () => {
    expect(checkMedicalAdText("Consulta com urologista em Vitória da Conquista")).toEqual([]);
  });

  it("barra superlativo, gratuidade/desconto e antes e depois", () => {
    expect(checkMedicalAdText("O melhor urologista da Bahia")).toContain("superlativo");
    expect(checkMedicalAdText("Consulta grátis nesta semana")).toContain("gratuidade, desconto ou sorteio");
    expect(checkMedicalAdText("Veja o antes e depois")).toContain("antes e depois");
  });

  it("reaproveita a trava clínica (promessa de resultado)", () => {
    expect(checkMedicalAdText("Resultado garantido em 30 dias").length).toBeGreaterThan(0);
  });
});

describe("buildMarketingMessages", () => {
  it("leva o perfil da clínica e as regras do CFM ao prompt", () => {
    const [system, user] = buildMarketingMessages("google", profile, { service: "Consulta de urologia", radiusKm: 30 });
    expect(system.content).toMatch(/CFM/);
    expect(system.content).toMatch(/JSON/);
    expect(user.content).toContain("Clínica Urolaser");
    expect(user.content).toContain("Vitória da Conquista");
    expect(user.content).toContain("Urologia");
    expect(user.content).toContain("Consulta de urologia");
  });

  it("relatório não pede JSON e leva os números colados", () => {
    const [system, user] = buildMarketingMessages("relatorio", profile, { service: "", reportData: "CTR 1,2%; CPC R$ 3,10" });
    expect(system.content).not.toMatch(/JSON/);
    expect(user.content).toContain("CPC R$ 3,10");
  });
});

describe("parseGoogleAds", () => {
  const raw = {
    adGroups: [
      {
        name: "Urologista",
        keywords: ["urologista vitoria da conquista", "urologista vitoria da conquista", "consulta urologista"],
        headlines: ["Urologista em Conquista", "O melhor urologista da Bahia", "Um título longo demais para o limite de trinta"],
        descriptions: ["Agende pelo WhatsApp com a equipe da clínica.", "Consulta grátis hoje."],
      },
    ],
    negativeKeywords: ["gratis", "sus", "emprego"],
    sitelinks: [{ text: "Fale no WhatsApp", description: "Atendimento de seg a sex" }],
  };

  it("remove repetidos, textos acima do limite e textos barrados, avisando", () => {
    const out = parseGoogleAds(raw);
    const g = out.adGroups[0];
    expect(g.keywords).toEqual(["urologista vitoria da conquista", "consulta urologista"]);
    expect(g.headlines).toEqual(["Urologista em Conquista"]);
    expect(g.descriptions).toEqual(["Agende pelo WhatsApp com a equipe da clínica."]);
    expect(out.negativeKeywords).toEqual(["gratis", "sus", "emprego"]);
    expect(out.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it("põe a primeira letra de títulos e descrições em maiúscula", () => {
    const out = parseGoogleAds({ adGroups: [{ name: "g", keywords: ["x"], headlines: ["consulta com urologista"], descriptions: ["agende pelo whatsapp."] }] });
    expect(out.adGroups[0].headlines).toEqual(["Consulta com urologista"]);
    expect(out.adGroups[0].descriptions).toEqual(["Agende pelo whatsapp."]);
  });

  it("aguenta resposta torta sem estourar", () => {
    expect(parseGoogleAds(null).adGroups).toEqual([]);
    expect(parseGoogleAds({ adGroups: "x" }).adGroups).toEqual([]);
  });
});

describe("parseMetaAds", () => {
  it("põe o responsável técnico no texto e descarta variação barrada", () => {
    const out = parseMetaAds(
      {
        variations: [
          { primaryText: "Cuide da saúde do homem com quem entende.", headline: "Consulta de urologia", description: "Agende pelo WhatsApp", cta: "Enviar mensagem" },
          { primaryText: "100% de sucesso garantido!", headline: "Resultado garantido", description: "", cta: "Saiba mais" },
        ],
        audience: { ageMin: 35, ageMax: 70, interests: ["Saúde masculina"], radiusKm: 25 },
      },
      profile,
    );
    expect(out.variations).toHaveLength(1);
    expect(out.variations[0].primaryText).toContain("RT: Dr. Ricardo Lima — CRM-BA 12345");
    expect(out.audience.radiusKm).toBe(25);
    expect(out.warnings.length).toBeGreaterThan(0);
  });

  it("avisa quando a clínica não tem responsável técnico cadastrado", () => {
    const out = parseMetaAds({ variations: [], audience: {} }, { ...profile, technicalDirector: null });
    expect(out.warnings.join(" ")).toMatch(/responsável técnico/);
  });
});

describe("googleAdsCsv", () => {
  it("gera CSV do Google Ads Editor, tudo pausado, com aspas escapadas", () => {
    const csv = googleAdsCsv("Urologia — Search", {
      adGroups: [{ name: "Urologista", keywords: ["consulta urologista"], headlines: ['Urologista "Conquista"'], descriptions: ["Agende já."] }],
      negativeKeywords: ["sus"],
      sitelinks: [],
      warnings: [],
    }, { finalUrl: "https://exemplo.com.br", dailyBudget: 50 });
    const lines = csv.trim().split("\n");
    expect(lines[0]).toMatch(/^Campaign,Campaign Status,Budget,Ad Group,Keyword,Criterion Type/);
    expect(csv).toContain("Paused");
    expect(csv).toContain('"Urologista ""Conquista"""');
    expect(csv).toContain("Negative Phrase");
    expect(csv).toContain("https://exemplo.com.br");
  });
});

describe("termos que a clínica não usa", () => {
  it("checkMedicalAdText aponta o termo da lista da clínica", () => {
    expect(checkMedicalAdText("Consulta acessível com urologista", ["acessível"])).toEqual(["termo que a clínica não usa: acessível"]);
    expect(checkMedicalAdText("Consulta acessível com urologista")).toEqual([]);
  });

  it("parseGoogleAds e parseMetaAds tiram o texto com termo da lista", () => {
    const g = parseGoogleAds(
      { adGroups: [{ name: "g", keywords: ["x"], headlines: ["consulta acessível", "agende hoje"], descriptions: ["agende pelo whatsapp."] }] },
      ["acessível"],
    );
    expect(g.adGroups[0].headlines).toEqual(["Agende hoje"]);
    const m = parseMetaAds(
      { variations: [{ primaryText: "Urologia acessível", headline: "Agende", description: "" }], audience: {} },
      { ...profile, bannedTerms: ["acessível"] },
    );
    expect(m.variations).toEqual([]);
  });
});
