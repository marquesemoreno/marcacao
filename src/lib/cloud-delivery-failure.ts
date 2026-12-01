/** Falha de ENTREGA na API oficial: a Meta aceita o envio (200) e só depois avisa, pelo
 * webhook de status, que não entregou. Até 01/12/2026 isso era ignorado: lembrete e
 * disparo ficavam "enviados" — no dia em que a conta da Urolaser ficou com pagamento
 * pendente (131042), 27 lembretes e 210 disparos sumiram sem ninguém saber.
 *
 * scope "account": problema da conta inteira (pagamento, bloqueio, limite) — tudo o mais que
 *   sair vai falhar igual: volta pra fila e pausa lembretes/campanhas da clínica.
 * scope "recipient": problema daquele número — marca a falha com o motivo e não insiste. */

export type CloudFailure = { scope: "account" | "recipient"; retry: boolean; label: string };

const ACCOUNT: Record<number, string> = {
  131042: "pagamento pendente na conta do WhatsApp Business",
  131031: "conta do WhatsApp Business bloqueada pela Meta",
  131048: "limite de envio por spam atingido (a Meta segurou os envios)",
  368: "conta temporariamente restrita pela Meta por violação de política",
};

const RECIPIENT: Record<number, string> = {
  131026: "número sem WhatsApp ou que não aceita a mensagem",
  131049: "a Meta segurou para não cansar o paciente (limite de engajamento)",
  131047: "paciente não escreve há mais de 24 h — só modelo aprovado",
  130472: "número está num experimento/teste da Meta",
  131050: "o paciente bloqueou mensagens de empresas",
};

export function parseCloudErrorCode(error: string | undefined | null): number | null {
  const m = error?.match(/^\s*(\d{3,6})\b/);
  return m ? Number(m[1]) : null;
}

export function classifyCloudFailure(code: number | null): CloudFailure {
  if (code !== null && ACCOUNT[code]) return { scope: "account", retry: true, label: `${ACCOUNT[code]} (Meta ${code})` };
  if (code !== null && RECIPIENT[code]) return { scope: "recipient", retry: false, label: `${RECIPIENT[code]} (Meta ${code})` };
  return { scope: "recipient", retry: false, label: code === null ? "A Meta não entregou a mensagem" : `A Meta não entregou a mensagem (código ${code})` };
}
