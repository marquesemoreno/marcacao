import { describe, expect, it } from "vitest";
import { devidoDaConta, emailCobranca, linkWhatsapp, mensagemCobranca, passoDevido, remetenteCobranca } from "./cobranca";

/** Régua de cobrança (fatia 1): −3, +1, +7 e +15 dias do vencimento; um passo por vez. */

describe("passoDevido", () => {
  it("3 dias antes avisa; no dia do vencimento nada; depois +1, +7, +15", () => {
    const p = (hoje: string) => passoDevido({ vencimento: "2026-12-16", hoje, feitos: [] })?.passo ?? null; // quarta
    expect([p("2026-12-12"), p("2026-12-13"), p("2026-12-15"), p("2026-12-16"), p("2026-12-17"), p("2026-12-22"), p("2026-12-23"), p("2026-12-31"), p("2027-03-01")]).toEqual([null, -3, -3, null, 1, 1, 7, 15, 15]);
  });
  it("só o passo mais recente que venceu; feito (ou pulado) não volta", () => {
    expect(passoDevido({ vencimento: "2026-12-01", hoje: "2026-12-20", feitos: [] })).toEqual({ passo: 15, dias: 19 });
    expect(passoDevido({ vencimento: "2026-12-01", hoje: "2026-12-20", feitos: [15] })).toBeNull();
    expect(passoDevido({ vencimento: "2026-12-01", hoje: "2026-12-09", feitos: [1] })).toEqual({ passo: 7, dias: 8 });
  });
  it("vencimento no sábado ou domingo conta a partir da segunda", () => {
    expect(passoDevido({ vencimento: "2026-12-19", hoje: "2026-12-21", feitos: [] })).toBeNull(); // sáb → seg 21: vence hoje
    expect(passoDevido({ vencimento: "2026-12-20", hoje: "2026-12-22", feitos: [] })).toEqual({ passo: 1, dias: 1 }); // dom → seg 21
  });
});

describe("mensagemCobranca", () => {
  const base = { descricao: "Aluguel sala 3", faltaCentavos: 150000, vencimento: "2026-12-16", clinica: "Clínica Vida" };
  it("antes do vencimento é lembrete; atrasada cita os dias; do 2º passo vencido em diante pede para desconsiderar se já pagou", () => {
    expect(mensagemCobranca({ ...base, passo: -3 })).toBe("Olá! Aqui é da Clínica Vida. Lembrando que Aluguel sala 3, de R$ 1.500,00, vence em 16/12/2026. Qualquer dúvida, é só responder.");
    expect(mensagemCobranca({ ...base, passo: 1 })).toBe("Olá! Aqui é da Clínica Vida. Aluguel sala 3, de R$ 1.500,00, venceu em 16/12/2026 e ainda não identificamos o pagamento. Pode nos dizer quando consegue pagar?");
    expect(mensagemCobranca({ ...base, passo: 7 })).toBe("Olá! Aqui é da Clínica Vida. Aluguel sala 3, de R$ 1.500,00, venceu em 16/12/2026 e segue em aberto. Pode nos dizer quando consegue pagar? Se já pagou, desconsidere esta mensagem.");
    expect(mensagemCobranca({ ...base, passo: 15 })).toContain("Se já pagou, desconsidere");
  });
});

describe("devidoDaConta com Pix", () => {
  const base = { etapa: "APROVADO", faltaCentavos: 1000, vencimento: "2026-12-16", descricao: "Aluguel", telefone: "71999991234", email: null, feitos: [], clinica: "Vida", hoje: "2026-12-17" };
  it("o código vai sozinho na última linha, também no link do WhatsApp; sem Pix a mensagem não muda", () => {
    const d = devidoDaConta({ ...base, pix: "000201ABC" })!;
    expect(d.mensagem.split("\n").slice(-2)).toEqual(["Pix copia e cola:", "000201ABC"]);
    expect(d.whatsapp).toContain(encodeURIComponent("\n000201ABC"));
    expect(devidoDaConta({ ...base, pix: null })!.mensagem).not.toMatch(/Pix|\n/);
    expect(emailCobranca({ passo: 1, descricao: "x", mensagem: d.mensagem, clinica: "Vida", contato: null }).html).toContain("<br>Pix copia e cola:<br>000201ABC</p>");
  });
});

describe("linkWhatsapp", () => {
  it("põe o 55 e codifica o texto; sem DDD não dá link", () => {
    expect(linkWhatsapp("(71) 99999-1234", "Olá, tudo bem?")).toBe("https://wa.me/5571999991234?text=Ol%C3%A1%2C%20tudo%20bem%3F");
    expect(linkWhatsapp("+55 71 3333-1234", "x")).toBe("https://wa.me/557133331234?text=x");
    expect(linkWhatsapp("(55) 99999-1234", "x")).toBe("https://wa.me/5555999991234?text=x"); // DDD 55 (RS)
    expect(linkWhatsapp("071 99999-1234", "x")).toBeNull(); // 0 na frente: não adivinha
    expect(linkWhatsapp("99999-1234", "x")).toBeNull();
    expect(linkWhatsapp(null, "x")).toBeNull();
  });
});

describe("e-mail de cobrança (fatia 2)", () => {
  it("assunto pelo passo; texto com o contato da clínica; html escapado", () => {
    expect(emailCobranca({ passo: -3, descricao: "Aluguel <sala>", mensagem: "Olá & tchau", clinica: "Clínica Vida", contato: "(71) 3333-1234" })).toEqual({
      subject: "Lembrete de vencimento: Aluguel <sala>",
      text: "Olá & tchau\n\nClínica Vida · (71) 3333-1234",
      html: "<p>Olá &amp; tchau</p><p style=\"color:#64748b;font-size:13px\">Clínica Vida · (71) 3333-1234</p>",
    });
    expect(emailCobranca({ passo: 7, descricao: "Aluguel", mensagem: "x", clinica: "Clínica Vida", contato: null })).toMatchObject({ subject: "Conta em aberto: Aluguel", text: "x\n\nClínica Vida" });
  });
  it("remetente com o nome da clínica e o endereço configurado", () => {
    expect(remetenteCobranca("Clínica <avisos@conecta.com.br>", 'Vida "Centro"')).toBe('"Vida Centro" <avisos@conecta.com.br>');
    expect(remetenteCobranca("avisos@conecta.com.br", "Vida")).toBe('"Vida" <avisos@conecta.com.br>');
    expect(remetenteCobranca("", "Vida")).toBeNull();
  });
});
