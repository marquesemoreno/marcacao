/** Vídeo 7 — Segurança e LGPD (docs/gravacao-video-7.md). Login de gestão.
 * Os botões de segurança só recebem o cursor: clicar "Sair dos outros aparelhos" derrubaria as outras sessões da demo. */
import type { Cena, Diretor } from "../gravar";

const PERFIL = "gestao" as const;
const titulo = (d: Diretor, t: string | RegExp) => d.page.getByRole("heading", { name: t }).first();
/** Abre a página com o elemento no meio da tela (antes de gravar). */
const abrirEm = (rota: string, alvo: (d: Diretor) => ReturnType<Diretor["texto"]>) => async (d: Diretor) => {
  await d.ir(rota);
  const l = alvo(d);
  await l.waitFor({ state: "visible", timeout: 60_000 });
  await l.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await d.pausa(600);
};

export const cenas: Cena[] = [
  {
    id: "v7-c1",
    perfil: PERFIL,
    preparar: abrirEm("/clinic/perfil", (d) => titulo(d, "Segurança")),
    acoes: async (d) => {
      await d.mover(titulo(d, "Verificação em duas etapas"), { pausa: 1500 });
      await d.mover(d.texto(/ninguém entra sem o código/), { pausa: 1500 });
      await d.mover(titulo(d, "Verificação em duas etapas").locator("xpath=..").getByRole("button", { name: "Configurar" }).or(d.page.getByRole("button", { name: "Configurar" })).first(), { pausa: 1500 });
    },
  },
  {
    id: "v7-c2",
    perfil: PERFIL,
    acoes: async (d) => {
      await d.mover(titulo(d, "Outros aparelhos"), { pausa: 900 });
      await d.mover(d.page.getByRole("button", { name: "Sair dos outros aparelhos" }), { pausa: 1800 });
      await d.mover(titulo(d, "Últimas entradas"), { pausa: 900 });
      await d.mover(d.page.getByRole("listitem").filter({ hasText: /Chrome|Windows|Edge|Safari/ }).first(), { pausa: 1500 });
    },
  },
  {
    id: "v7-c3",
    perfil: PERFIL,
    preparar: async (d) => {
      await d.ir("/clinic/relatorio?aba=faturamento");
      await titulo(d, /^Faturamento —/).waitFor({ timeout: 60_000 });
      await d.pausa(600);
    },
    acoes: async (d) => {
      await d.mover(d.page.getByRole("link", { name: "Faturamento" }), { pausa: 900 });
      await d.mover(d.texto(/Só a gestão vê esta aba/), { pausa: 2500 });
    },
  },
  {
    id: "v7-c4",
    perfil: PERFIL,
    preparar: async (d) => {
      await d.ir("/clinic/acessos");
      await d.page.getByRole("table").waitFor({ timeout: 60_000 });
      await d.pausa(600);
    },
    acoes: async (d) => {
      const linhas = d.page.getByRole("table").getByRole("row");
      await d.mover(d.page.getByRole("columnheader", { name: "Quando" }), { pausa: 700 });
      await d.mover(d.page.getByRole("columnheader", { name: "Usuário" }), { pausa: 700 });
      await d.mover(d.page.getByRole("columnheader", { name: "Paciente" }), { pausa: 700 });
      await d.mover(d.page.getByRole("columnheader", { name: "Ação" }), { pausa: 700 });
      await d.mover(linhas.nth(1).getByRole("cell").last(), { pausa: 900 });
      await d.mover(linhas.nth(3).getByRole("cell").last(), { pausa: 900 });
    },
  },
  {
    id: "v7-c5",
    perfil: PERFIL,
    preparar: async (d) => {
      await d.ir("/clinic/contatos");
      await d.page.getByRole("link", { name: "Abrir ficha de Vinícius Tavares" }).click();
      const l = titulo(d, "Dados do paciente (LGPD)");
      await l.waitFor({ timeout: 60_000 });
      await l.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await d.pausa(800);
    },
    acoes: async (d) => {
      await d.mover(titulo(d, "Dados do paciente (LGPD)"), { pausa: 1500 });
      await d.mover(d.texto(/pede uma cópia dos dados/), { pausa: 1500 });
      await d.mover(d.page.getByRole("button", { name: /Baixar arquivo dos dados/ }), { pausa: 2000 });
    },
  },
  {
    id: "v7-c6",
    perfil: PERFIL,
    preparar: abrirEm("/clinic/perfil", (d) => titulo(d, "Segurança")),
    acoes: async (d) => {
      await d.mover(titulo(d, "Segurança"), { pausa: 1500 });
    },
  },
];
