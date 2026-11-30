/** Vídeo 2 — Lembretes e confirmação automática (docs/gravacao-video-2.md). Só lê a demo:
 * abrir conversas marca como lida, nada mais muda. A v2-c8 (2º lembrete) saiu: não tem tela na clínica. */
import type { Cena, Diretor } from "../gravar";

/** Amanhã no fuso da clínica, AAAA-MM-DD (é o dia dos lembretes no seed). */
const amanha = (() => {
  const d = new Date(Date.now() + 24 * 3600_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
})();

const agendaAmanha = (d: Diretor) => d.ir(`/clinic/agenda?data=${amanha}&visao=dia`);
const chatTodas = async (d: Diretor) => {
  await d.ir("/clinic/inbox");
  await d.page.getByRole("button", { name: "Todas", exact: true }).click();
  await d.pausa(1200);
  // "Todas" abre sozinho a 1ª da fila (a da urgência, que não vai para o vídeo): começa numa neutra.
  await d.page.getByRole("button", { name: /^Abrir conversa com Simone Batista/ }).click();
  await d.page.getByText(/Tenho Bradesco, tem horário/).last().waitFor();
  await d.pausa(800);
};
const conversa = (d: Diretor, nome: string) => d.page.getByRole("button", { name: new RegExp(`^Abrir conversa com ${nome}`) });
/** Mensagem dentro da conversa aberta (a lista à esquerda também mostra o começo do texto). */
const msg = (d: Diretor, t: string | RegExp) => d.page.getByText(t).last();

export const cenas: Cena[] = [
  {
    id: "v2-c1",
    preparar: agendaAmanha,
    acoes: async (d) => {
      await d.mover(d.texto(/\d+ aguardando/), { pausa: 800 });
      await d.mover(d.texto("Lembrete enviado"), { pausa: 800 });
      await d.mover(d.texto(/\d+ confirmado/), { pausa: 700 });
    },
  },
  {
    id: "v2-c2",
    preparar: chatTodas,
    acoes: async (d) => {
      await d.clicar(conversa(d, "Fábio Azevedo"), { pausa: 700 });
      await d.mover(msg(d, /Lembrete da sua consulta amanhã/), { pausa: 1400 });
    },
  },
  {
    id: "v2-c3",
    preparar: async (d) => {
      await chatTodas(d);
      await d.page.getByRole("button", { name: "Ver finalizadas" }).click();
      await d.pausa(1500);
    },
    acoes: async (d) => {
      await d.clicar(conversa(d, "Carolina Peixoto"), { pausa: 600 });
      await d.mover(msg(d, "Confirmo! Obrigada 😊"), { pausa: 700 });
      await d.mover(msg(d, /Consulta confirmada! Até amanhã/), { pausa: 600 });
      await d.mover(d.page.getByText("Confirmada", { exact: true }).first(), { pausa: 800 });
    },
  },
  {
    id: "v2-c4",
    preparar: chatTodas,
    acoes: async (d) => {
      await d.mover(d.texto("Remarcação pendente"), { pausa: 700 });
      await d.clicar(conversa(d, "Fábio Azevedo"), { pausa: 400 });
      await d.mover(msg(d, "Preciso remarcar, não vou conseguir ir amanhã"), { pausa: 1100 });
    },
  },
  {
    id: "v2-c5",
    preparar: chatTodas,
    acoes: async (d) => {
      await d.clicar(conversa(d, "Helena Prado"), { pausa: 400 });
      await d.mover(msg(d, "Número errado, não conheço essa pessoa"), { pausa: 1100 });
    },
  },
  {
    id: "v2-c6",
    preparar: agendaAmanha,
    acoes: async (d) => {
      await d.clicar(d.page.getByRole("button", { name: /Lista de espera/ }), { pausa: 400 });
      await d.mover(d.texto("Oferecer vagas sozinho pelo WhatsApp"), { pausa: 1200 });
      await d.mover(d.texto(/Esperando \(\d+\)/), { pausa: 800 });
    },
  },
  {
    id: "v2-c7",
    perfil: "gestao",
    preparar: (d) => d.ir("/clinic/relatorio"),
    acoes: async (d) => {
      await d.rolar(d.texto("Confirmações dos lembretes"));
      await d.mover(d.texto("Confirmações dos lembretes"), { pausa: 1400 });
    },
  },
];
