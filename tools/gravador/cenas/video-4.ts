/** Vídeo 4 — CRM, pacientes e marcadores (docs/gravacao-video-4.md). Login de gestão; nada aqui muda a demo. */
import type { Cena, Diretor } from "../gravar";

const PERFIL = "gestao" as const;
const titulo = (d: Diretor, t: string | RegExp) => d.page.getByRole("heading", { name: t }).first();
const crm = async (d: Diretor) => {
  await d.ir("/clinic/crm");
  await titulo(d, "Novos").waitFor({ timeout: 60_000 });
  await d.pausa(600);
};
/** Select nativo: o cursor vai até ele e a opção é escolhida sem abrir a lista do sistema. */
async function escolher(d: Diretor, select: ReturnType<Diretor["texto"]>, rotulo: string) {
  await d.mover(select, { pausa: 400 });
  await select.selectOption({ label: rotulo });
  await d.pausa(900);
}

export const cenas: Cena[] = [
  {
    id: "v4-c1",
    perfil: PERFIL,
    preparar: crm,
    acoes: async (d) => {
      for (const etapa of ["Novos", "Em atendimento", "Orçamento", "Agendado"]) await d.mover(titulo(d, etapa), { pausa: 1100 });
    },
  },
  {
    id: "v4-c2",
    perfil: PERFIL,
    preparar: crm,
    acoes: async (d) => {
      await escolher(d, d.page.getByRole("combobox", { name: "Filtrar por campanha" }), "Instagram Ads");
      await d.clicar(d.page.getByRole("radio", { name: "Por campanha" }), { pausa: 1500 });
      await d.clicar(d.page.getByRole("radio", { name: "Aguardando resposta (>15 min)" }), { pausa: 1500 });
    },
  },
  {
    id: "v4-c3",
    perfil: PERFIL,
    preparar: crm,
    acoes: async (d) => {
      await d.clicar(d.page.getByRole("button", { name: /orçamentos para cobrar/ }), { pausa: 1200 });
      await d.mover(d.texto(/Orçamento há \d+ dias/), { pausa: 1500 });
      await d.mover(d.page.locator("textarea").first(), { pausa: 2000 });
    },
  },
  {
    id: "v4-c4",
    perfil: PERFIL,
    preparar: async (d) => {
      await d.ir("/clinic/contatos");
      await d.page.getByRole("link", { name: "Abrir ficha de Vinícius Tavares" }).waitFor({ timeout: 60_000 });
    },
    acoes: async (d) => {
      await d.clicar(d.page.getByRole("link", { name: "Abrir ficha de Vinícius Tavares" }), { pausa: 300 });
      await d.esperar(() => d.page.getByRole("tab", { name: /Linha do tempo/ }).waitFor({ timeout: 60_000 }));
      await d.mover(d.page.getByRole("tab", { name: /Linha do tempo/ }), { pausa: 1000 });
      await d.clicar(d.page.getByRole("tab", { name: /Conversa/ }), { pausa: 1300 });
      await d.clicar(d.page.getByRole("tab", { name: /Agendamentos/ }), { pausa: 1300 });
    },
  },
  {
    id: "v4-c5",
    perfil: PERFIL,
    preparar: async (d) => {
      await d.ir("/clinic/marcadores");
      await d.page.getByRole("table", { name: "Marcadores cadastrados" }).waitFor({ timeout: 60_000 });
    },
    acoes: async (d) => {
      await d.mover(d.texto("Lene — Central de Marcação"), { pausa: 900 });
      await d.mover(d.texto("#m-lene"), { pausa: 900 });
      await d.clicar(d.page.getByRole("button", { name: "Copiar link de Lene — Central de Marcação" }), { pausa: 1500 });
    },
  },
  {
    id: "v4-c6",
    perfil: PERFIL,
    preparar: async (d) => {
      await d.ir("/clinic/relatorio?aba=marcadores");
      await d.page.getByRole("table").first().waitFor({ timeout: 60_000 });
    },
    acoes: async (d) => {
      await d.mover(d.texto(/Pacientes indicados/), { pausa: 1000 });
      await d.mover(d.texto("Agendaram"), { pausa: 900 });
      await d.mover(d.texto("Atendidos"), { pausa: 900 });
      await d.mover(d.page.getByRole("table").first().getByRole("row").nth(1), { pausa: 1500 });
    },
  },
  {
    id: "v4-c6b",
    perfil: PERFIL,
    preparar: async (d) => {
      await d.ir("/clinic/disparos");
      await d.page.getByRole("button", { name: "Configurar" }).waitFor({ timeout: 60_000 });
    },
    acoes: async (d) => {
      await d.clicar(d.page.getByRole("button", { name: "Configurar" }), { pausa: 500 });
      await d.clicar(d.page.getByRole("button", { name: /Automações/ }), { pausa: 1000 });
      await d.mover(d.texto("Orçamento parado"), { pausa: 1800 });
      await d.mover(d.texto("Aguardando retorno"), { pausa: 1800 });
    },
  },
  {
    id: "v4-c6c",
    perfil: PERFIL,
    preparar: async (d) => {
      await d.ir("/clinic/tarefas");
      await titulo(d, /Atrasadas/).waitFor({ timeout: 60_000 });
      await titulo(d, /Atrasadas/).evaluate((el) => el.scrollIntoView({ block: "center" }));
    },
    acoes: async (d) => {
      await d.mover(titulo(d, /Atrasadas/), { pausa: 900 });
      await d.mover(titulo(d, /Para hoje/), { pausa: 900 });
      await d.mover(d.texto("Automação: Orçamento parado"), { pausa: 1500 });
    },
  },
  {
    id: "v4-c7",
    perfil: PERFIL,
    preparar: crm,
    acoes: async (d) => {
      await d.mover(titulo(d, "Novos"), { pausa: 1500 });
    },
  },
];
