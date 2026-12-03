/** Vídeo 3 — Agenda do dia, chegada, senhas e TV (docs/gravacao-video-3.md).
 * Grave num dia útil logo depois do seed (a agenda de hoje é montada em volta da hora do seed).
 * Muda a demo: envia a ficha e faz o "Cheguei" do paciente do link, chama pacientes na TV e marca
 * um atendimento como concluído. Para regravar c3, c4, c6, c6b ou c8, rode o seed de novo. */
import type { Cena, Diretor } from "../gravar";
import { BASE_URL, linksDemo } from "../comum";

const agendaHoje = (d: Diretor) => d.ir("/clinic/agenda");
const chamarNaFila = (d: Diretor) => d.page.getByRole("button", { name: "Chamar", exact: true }).first();

export const cenas: Cena[] = [
  {
    id: "v3-c1",
    preparar: agendaHoje,
    acoes: async (d) => {
      await d.mover(d.texto(/\d+ pacientes/), { pausa: 700 });
      await d.mover(d.texto(/\d+ confirmado/), { pausa: 700 });
      await d.mover(d.texto(/\d+ chegou/), { pausa: 700 });
      await d.mover(d.texto(/\d+ em atendimento/), { pausa: 700 });
      await d.mover(d.texto(/\d+ faltou/), { pausa: 900 });
    },
  },
  {
    id: "v3-c2",
    preparar: agendaHoje,
    acoes: async (d) => {
      await d.clicar(d.page.getByRole("button", { name: "Semana", exact: true }).or(d.page.getByRole("tab", { name: "Semana" })).first(), { pausa: 800 });
      await d.mover(d.texto("Carga por médico"), { pausa: 700 });
      await d.mover(d.page.getByText("Dra. Lívia Andrade").filter({ visible: true }).last(), { pausa: 1200 });
      await d.mover(d.texto("Total"), { pausa: 900 });
    },
  },
  {
    id: "v3-c3",
    perfil: "celular",
    preparar: (d) => d.ir(linksDemo().ficha),
    acoes: async (d) => {
      await d.mover(d.texto(/^Olá/), { pausa: 700 });
      await d.digitar(d.page.getByLabel("Qual o motivo da consulta?"), "Dor de cabeça frequente");
      await d.clicar(d.page.getByText("Sim", { exact: true }).nth(0), { pausa: 300 });
      await d.clicar(d.page.getByText("Não", { exact: true }).nth(1), { pausa: 300 });
      await d.rolar(d.page.getByRole("button", { name: "Enviar ficha" }));
      await d.clicar(d.page.getByRole("checkbox").last(), { pausa: 300 });
      await d.clicar(d.page.getByRole("button", { name: "Enviar ficha" }), { pausa: 1200 });
      await d.mover(d.texto("Ficha enviada"), { pausa: 1000 });
    },
  },
  {
    id: "v3-c4",
    perfil: "celular",
    preparar: (d) => d.ir(linksDemo().ficha),
    acoes: async (d) => {
      await d.mover(d.texto("Já está na clínica?"), { pausa: 600 });
      await d.clicar(d.page.getByRole("button", { name: /Cheguei/ }), { pausa: 800 });
      await d.mover(d.texto(/Sua senha/), { pausa: 1500 });
    },
  },
  {
    id: "v3-c5",
    preparar: agendaHoje,
    acoes: async (d) => {
      await d.mover(d.texto("Recepção agora"), { pausa: 800 });
      await d.mover(d.page.getByText("Aguardando", { exact: true }).filter({ visible: true }).first(), { pausa: 700 });
      await d.mover(d.page.getByText(/esperando \d+ min/).first(), { pausa: 1200 });
    },
  },
  {
    id: "v3-c6",
    preparar: agendaHoje,
    acoes: async (d) => {
      await d.clicar(chamarNaFila(d), { pausa: 1200 });
    },
  },
  {
    id: "v3-c6b",
    preparar: async (d) => {
      await d.ir(linksDemo().tv);
      // A TV pode pedir um toque para liberar o som; não aparece no vídeo.
      const ativar = d.page.getByRole("button", { name: /som|ativar|come[cç]ar|iniciar/i }).first();
      if (await ativar.isVisible().catch(() => false)) await ativar.click();
      await d.pausa(1500);
    },
    acoes: async (d) => {
      // A chamada sai de outra aba (a recepção), fora do vídeo: a TV reage ao vivo.
      const recepcao = await d.page.context().newPage();
      await recepcao.goto(`${BASE_URL}/clinic/agenda`, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await recepcao.getByRole("button", { name: "Chamar", exact: true }).first().click({ timeout: 60_000 });
      await d.page.bringToFront();
      await d.pausa(7000);
      await recepcao.close();
    },
  },
  {
    id: "v3-c7",
    perfil: "medico",
    preparar: (d) => d.ir("/clinic/medico"),
    acoes: async (d) => {
      await d.clicar(d.page.getByRole("button", { name: /Ver respostas/ }).first(), { pausa: 900 });
      await d.mover(d.texto(/motivo da consulta/i), { pausa: 1000 });
      await d.mover(d.texto(/abertura fica registrada/), { pausa: 1200 });
    },
  },
  {
    id: "v3-c8",
    perfil: "medico",
    preparar: (d) => d.ir("/clinic/medico"),
    acoes: async (d) => {
      await d.clicar(d.page.getByRole("button", { name: "Chamar", exact: true }).first(), { pausa: 1500 });
      await d.clicar(d.page.getByRole("button", { name: /Atendido/ }).first(), { pausa: 1200 });
    },
  },
  {
    id: "v3-c9",
    preparar: agendaHoje,
    acoes: async (d) => {
      await d.mover(d.page.getByRole("heading").first(), { pausa: 1500 });
    },
  },
];
