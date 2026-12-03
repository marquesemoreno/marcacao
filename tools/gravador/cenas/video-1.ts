/** Vídeo 1 — Chat: WhatsApp oficial + Instagram + IA (docs/gravacao-video-1.md).
 * ATENÇÃO: muda a demo (envia mensagens ao Otávio e ao Diego, finaliza o Otávio). Nada sai de
 * verdade, mas para regravar a v1-c3, c4 ou c8 rode o seed de novo. Ordem importa: c8 finaliza
 * o Otávio que a c3 respondeu. */
import type { Cena, Diretor } from "../gravar";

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
const msg = (d: Diretor, t: string | RegExp) => d.page.getByText(t).last();
const enviar = (d: Diretor) => d.page.getByRole("button", { name: "Enviar", exact: true });

export const cenas: Cena[] = [
  {
    id: "v1-c1",
    preparar: chatTodas,
    acoes: async (d) => {
      await d.mover(d.texto(/esperando você/), { pausa: 1000 });
      await d.mover(conversa(d, "Simone Batista"), { pausa: 900 });
      await d.mover(conversa(d, "Carol Peixoto"), { pausa: 900 });
      await d.mover(conversa(d, "Natália Farias"), { pausa: 800 });
    },
  },
  {
    id: "v1-c2",
    perfil: "gestao",
    preparar: (d) => d.ir("/clinic/whatsapp"),
    acoes: async (d) => {
      await d.rolar(d.texto("Números conectados"));
      await d.mover(d.texto("Ativa no Chat"), { pausa: 1200 });
      await d.mover(d.texto("Chat e lembretes pela API oficial"), { pausa: 1500 });
    },
  },
  {
    id: "v1-c3",
    preparar: chatTodas,
    acoes: async (d) => {
      await d.clicar(conversa(d, "Otávio Brandão"), { pausa: 500 });
      await d.mover(msg(d, /Vi o anúncio no Instagram do check-up/), { pausa: 800 });
      await d.clicar(d.page.getByRole("button", { name: "Gerar sugestões" }), { pausa: 300 });
      const inserir = d.page.getByRole("button", { name: "Inserir no chat" }).first();
      await inserir.waitFor({ timeout: 40_000 });
      await d.mover(inserir.locator("xpath=ancestor::div[2]"), { pausa: 900 });
      await d.clicar(inserir, { pausa: 600 });
      await d.clicar(enviar(d), { pausa: 1200 });
    },
  },
  {
    id: "v1-c4",
    preparar: chatTodas,
    acoes: async (d) => {
      await d.clicar(conversa(d, "Diego Correia"), { pausa: 500 });
      await d.clicar(d.page.getByRole("button", { name: "Respostas rápidas" }), { pausa: 500 });
      await d.clicar(d.page.getByText("boas-vindas", { exact: true }), { pausa: 700 });
      await d.mover(d.page.getByRole("textbox", { name: /Digite a resposta/ }), { pausa: 900 });
      await d.clicar(enviar(d), { pausa: 1200 });
    },
  },
  {
    id: "v1-c5",
    preparar: chatTodas,
    acoes: async (d) => {
      await d.clicar(conversa(d, "Carol Peixoto"), { pausa: 600 });
      await d.mover(msg(d, /Vi o post do check-up/), { pausa: 1500 });
    },
  },
  {
    id: "v1-c6",
    preparar: chatTodas,
    acoes: async (d) => {
      await d.clicar(conversa(d, "Natália Farias"), { pausa: 500 });
      await d.clicar(d.page.getByRole("button", { name: "Reproduzir áudio" }), { pausa: 1200 });
      // A transcrição fica salva: na 1ª gravação clica em Transcrever, nas seguintes só mostra o texto.
      const transcrever = d.page.getByRole("button", { name: "Transcrever áudio (IA)" });
      if (await transcrever.isVisible()) await d.clicar(transcrever, { pausa: 2500 });
      else await d.mover(msg(d, /Aqui é a Natália/), { pausa: 2000 });
      await d.mover(msg(d, "pedido-ultrassom.pdf"), { pausa: 1200 });
    },
  },
  {
    id: "v1-c7",
    preparar: (d) => d.ir("/clinic/agenda"),
    acoes: async (d) => {
      await d.clicar(d.page.getByRole("button", { name: "Abrir Copiloto da Recepção" }), { pausa: 600 });
      await d.digitar(d.page.getByPlaceholder(/desmarcar consulta/), "tem horário com a Dra. Lívia na quinta?");
      await d.page.keyboard.press("Enter");
      // A IA leva alguns segundos: a espera é cortada do vídeo. Hoje pode ser quinta, então não dá para
      // esperar o texto "quinta-feira" (a agenda já mostra): espera o "Pensando…" sumir.
      const pensando = d.page.getByText(/Pensando/).filter({ visible: true });
      await d.esperar(async () => {
        await pensando.first().waitFor({ timeout: 10_000 }).catch(() => {});
        await d.page.waitForFunction(() => !/Pensando/.test(document.body.innerText), undefined, { timeout: 90_000 });
      });
      await d.mover(d.page.getByText(/Lívia/).filter({ visible: true }).last(), { pausa: 3000 });
    },
  },
  {
    id: "v1-c8",
    preparar: chatTodas,
    acoes: async (d) => {
      await d.clicar(conversa(d, "Otávio Brandão"), { pausa: 500 });
      await d.clicar(d.page.getByRole("button", { name: "Menu de Ações do Atendimento" }), { pausa: 400 });
      await d.clicar(d.page.getByRole("button", { name: "Finalizar Atendimento" }), { pausa: 600 });
      await d.clicar(d.page.getByText("Agendou", { exact: true }).last(), { pausa: 700 });
      await d.clicar(d.page.getByRole("button", { name: "Finalizar", exact: true }), { pausa: 1200 });
    },
  },
  {
    id: "v1-c8b",
    perfil: "gestao",
    preparar: (d) => d.ir("/clinic/ia"),
    acoes: async (d) => {
      await d.rolar(d.texto("Convênios aceitos"));
      await d.mover(d.texto("Convênios aceitos"), { pausa: 800 });
      await d.mover(d.texto(/Convênios que atendemos: Unimed/), { pausa: 1500 });
    },
  },
  {
    id: "v1-c8c",
    preparar: chatTodas,
    acoes: async (d) => {
      await d.clicar(conversa(d, "Lívia Cunha"), { pausa: 500 });
      await d.mover(msg(d, /Voltou para a fila/), { pausa: 1300 });
      await d.clicar(d.page.getByRole("link", { name: "Esperando", exact: true }), { pausa: 800 });
      await d.mover(d.page.getByRole("link", { name: /^Lívia Cunha/ }), { pausa: 1300 });
    },
  },
  {
    id: "v1-c9",
    preparar: async (d) => {
      await chatTodas(d);
      await d.page.getByRole("button", { name: "Ver finalizadas" }).click();
      await d.pausa(1500);
    },
    acoes: async (d) => {
      await d.clicar(conversa(d, "Sérgio Moura"), { pausa: 600 });
      await d.mover(msg(d, /Vamos finalizar este atendimento/), { pausa: 1300 });
      await d.mover(msg(d, /finalizado automaticamente/), { pausa: 1300 });
    },
  },
  {
    id: "v1-c10",
    preparar: chatTodas,
    acoes: async (d) => {
      await d.mover(d.texto("Fila de Atendimento"), { pausa: 1500 });
    },
  },
];
