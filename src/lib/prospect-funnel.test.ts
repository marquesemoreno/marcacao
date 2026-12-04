import { describe, expect, it } from "vitest";
import { firstMessage, parseProspectCsv, runProspectFunnel } from "./prospect-funnel";

const scraperCsv = [
  "title,category,phone,website,review_rating,review_count,address,status,link,place_id,images,user_reviews",
  'Clínica Sorriso,Dentista,+55 77 98888-1111,,4.9,42,"Rua A, 10 - Centro, Vitória da Conquista - BA, 45000-000",,https://maps/1,p1,"[{""image"":""https://img/1.jpg""}]","[{""Name"":""Ana Paula"",""Rating"":5,""Description"":""Ótimo atendimento""}]"',
  "Clínica Sorriso,Dentista,+55 77 98888-1111,,4.9,42,Rua A,,https://maps/1,p1,,",
  "Odonto Site,Dentista,(77) 98888-2222,https://odontosite.com.br,4.8,30,Rua B Vitória da Conquista,,,p2,,",
  "Dente Insta,Dentista,(77) 98888-3333,https://instagram.com/dente,4.7,20,Rua C Vitória da Conquista,,,p3,,",
  "Odonto Fixo,Dentista,(77) 3422-0000,,4.9,50,Rua D Vitória da Conquista,,,p4,,",
  "Padaria Pão,Padaria,(77) 98888-4444,,4.9,80,Rua E Vitória da Conquista,,,p5,,",
  "Odonto Fraca,Dentista,(77) 98888-5555,,3.9,80,Rua F Vitória da Conquista,,,p6,,",
  "Odonto Fechada,Dentista,(77) 98888-6666,,4.9,80,Rua G Vitória da Conquista,Fechado permanentemente,,p7,,",
].join("\n");

describe("parseProspectCsv", () => {
  it("lê o CSV do scraper (vírgula, aspas, JSON nas colunas)", () => {
    const rows = parseProspectCsv(scraperCsv);
    expect(rows).toHaveLength(8);
    expect(rows[0]).toMatchObject({ title: "Clínica Sorriso", category: "Dentista", rating: 4.9, reviews: 42, placeId: "p1" });
    expect(rows[0].images).toEqual(["https://img/1.jpg"]);
    expect(rows[0].userReviews[0]).toMatchObject({ name: "Ana Paula", text: "Ótimo atendimento" });
  });

  it("lê a planilha do painel do scraper (ponto e vírgula, cabeçalho em português)", () => {
    const rows = parseProspectCsv("Nome;Categoria;Telefone;Site;Nota;Avaliações\nClínica X;Dentista;(77) 98888-0000;;4,8;25");
    expect(rows[0]).toMatchObject({ title: "Clínica X", phone: "(77) 98888-0000", rating: 4.8, reviews: 25 });
  });
});

describe("runProspectFunnel", () => {
  it("aplica as etapas e devolve só quem passou, mais avaliações primeiro", () => {
    const out = runProspectFunnel(parseProspectCsv(scraperCsv), { niche: "dentist|odonto", city: "Vitória da Conquista" });
    expect(out.candidates.map((c) => c.title)).toEqual(["Clínica Sorriso", "Dente Insta"]);
    expect(out.stages[0]).toEqual(["Encontradas (sem duplicadas)", 7]);
    expect(out.stages.map((s) => s[0])).toContain("Sem site na ficha (vazio ou só rede social)");
    expect(out.withSite).toBe(1);
  });

  it("rede social não conta como site e quem já é lead sai", () => {
    const rows = parseProspectCsv(scraperCsv);
    const out = runProspectFunnel(rows, { niche: "dentist", contactedPhones: new Set(["77988881111"]) });
    expect(out.candidates.map((c) => c.title)).toEqual(["Dente Insta"]);
  });
});

describe("firstMessage", () => {
  it("cita um fato verificável e faz uma pergunta só", () => {
    const [c] = runProspectFunnel(parseProspectCsv(scraperCsv), { niche: "dentist" }).candidates;
    const m = firstMessage(c, "Lucas");
    expect(m).toContain("Lucas");
    expect(m).toContain("Clínica Sorriso");
    expect(m).toContain("4,9 em 42 avaliações");
    expect(m.match(/\?/g)).toHaveLength(1);
  });
});
