import { describe, expect, it } from "vitest";
import { pickChatAutomation } from "./chat-automation-match";

const horario = { id: "a1", keyword: "horário", responseText: "Atendemos de 8h às 18h." };
const endereco = { id: "a2", keyword: "endereço", responseText: "Rua X, 10." };
const base = { automations: [horario, endereco], assigned: false, recentOutbound: [] as string[] };

describe("pickChatAutomation", () => {
  it("acha a palavra sem diferenciar maiúscula nem acento", () => {
    expect(pickChatAutomation({ ...base, text: "Qual o HORARIO de vocês?" })).toBe(horario);
  });
  it("só palavra inteira: 'oi' não dispara com 'boi'", () => {
    const oi = { id: "a3", keyword: "oi", responseText: "Olá! Como posso ajudar?" };
    expect(pickChatAutomation({ ...base, automations: [oi], text: "vi um boi" })).toBeNull();
    expect(pickChatAutomation({ ...base, automations: [oi], text: "oi, tudo bem?" })).toBe(oi);
  });
  it("conversa com atendente: não responde sozinho", () => {
    expect(pickChatAutomation({ ...base, assigned: true, text: "horário?" })).toBeNull();
  });
  it("não repete a mesma resposta já mandada há pouco nessa conversa", () => {
    expect(pickChatAutomation({ ...base, recentOutbound: [horario.responseText], text: "horário?" })).toBeNull();
  });
  it("sem texto ou sem palavra: nada", () => {
    expect(pickChatAutomation({ ...base, text: "" })).toBeNull();
    expect(pickChatAutomation({ ...base, text: "quero marcar" })).toBeNull();
  });
});
