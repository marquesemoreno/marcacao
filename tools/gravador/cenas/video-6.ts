/** Vídeo 6 — Relatórios e BI (docs/gravacao-video-6.md). Login de gestão; nada aqui muda a demo. */
import type { Cena, Diretor } from "../gravar";

const relatorio = (d: Diretor) => d.ir("/clinic/relatorio");
/** Abre o Relatório já com a seção no topo da tela (antes de gravar). */
const naSecao = (alvo: (d: Diretor) => ReturnType<Diretor["texto"]>) => async (d: Diretor) => {
  await relatorio(d);
  const l = alvo(d);
  await l.waitFor({ state: "visible", timeout: 60_000 });
  await l.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await d.pausa(600);
};
const titulo = (d: Diretor, t: string | RegExp) => d.page.getByRole("heading", { name: t }).first();

export const cenas: Cena[] = [
  {
    id: "v6-c1",
    perfil: "gestao",
    preparar: relatorio,
    acoes: async (d) => {
      await d.mover(d.texto("Conversas no período"), { pausa: 1200 });
      await d.mover(d.texto("Agendaram"), { pausa: 1200 });
      await d.mover(d.texto(/Respondidas em/), { pausa: 1500 });
    },
  },
  {
    id: "v6-c2",
    perfil: "gestao",
    preparar: naSecao((d) => titulo(d, "Funil e evolução")),
    acoes: async (d) => {
      await d.mover(titulo(d, "Funil e evolução"), { pausa: 1200 });
      await d.rolar(titulo(d, "Por que as conversas terminaram"));
      await d.mover(titulo(d, "Por que as conversas terminaram"), { pausa: 2500 });
    },
  },
  {
    id: "v6-c3",
    perfil: "gestao",
    preparar: naSecao((d) => titulo(d, "Origem dos pacientes")),
    acoes: async (d) => {
      await d.mover(titulo(d, "Conversão por canal de aquisição"), { pausa: 1500 });
      await d.rolar(titulo(d, "Por campanha"));
      await d.mover(titulo(d, "Por campanha"), { pausa: 1500 });
    },
  },
  {
    id: "v6-c4",
    perfil: "gestao",
    preparar: naSecao((d) => titulo(d, "Equipe e operação")),
    acoes: async (d) => {
      await d.mover(titulo(d, "Desempenho da equipe"), { pausa: 1500 });
      await d.mover(d.texto("Ana Souza"), { pausa: 1500 });
    },
  },
  {
    id: "v6-c5",
    perfil: "gestao",
    preparar: naSecao((d) => titulo(d, "Confirmações dos lembretes")),
    acoes: async (d) => {
      await d.mover(d.page.getByText("Confirmaram", { exact: true }).filter({ visible: true }).first(), { pausa: 2200 });
      await d.mover(d.texto("Não responderam o lembrete"), { pausa: 1800 });
    },
  },
  {
    id: "v6-c6",
    perfil: "gestao",
    preparar: naSecao((d) => titulo(d, "O que mudou e o que fazer")),
    acoes: async (d) => {
      await d.clicar(d.page.getByRole("button", { name: "Gerar resumo com IA" }), { pausa: 300 });
      await d.page.locator("[aria-live=polite]").filter({ visible: true }).first().waitFor({ timeout: 60_000 }).catch(() => {});
      await d.pausa(2500);
    },
  },
  {
    id: "v6-c7",
    perfil: "gestao",
    preparar: (d) => d.ir("/clinic/relatorio?aba=faturamento"),
    acoes: async (d) => {
      await d.mover(titulo(d, /^Faturamento —/), { pausa: 1500 });
      await d.rolar(titulo(d, "Últimos 12 meses — média por dia útil"));
      await d.mover(titulo(d, "Últimos 12 meses — média por dia útil"), { pausa: 2500 });
    },
  },
  {
    id: "v6-c8",
    perfil: "gestao",
    preparar: (d) => d.ir("/clinic/relatorio?aba=faturamento"),
    acoes: async (d) => {
      await d.rolar(titulo(d, /Valores fora do padrão/));
      await d.mover(titulo(d, /Valores fora do padrão/), { pausa: 1800 });
      await d.rolarPagina(-4000);
      await d.clicar(d.page.getByRole("link", { name: "Estoque" }), { pausa: 1500 });
      await d.mover(titulo(d, "Mais usados (30 dias)"), { pausa: 1500 });
    },
  },
  {
    id: "v6-c8b",
    perfil: "gestao",
    preparar: async (d) => {
      await d.ir("/clinic/relatorio?aba=ocupacao");
      await d.page.getByRole("progressbar").first().waitFor({ timeout: 60_000 });
      await d.pausa(800);
    },
    acoes: async (d) => {
      await d.mover(d.page.getByRole("progressbar").first(), { pausa: 1500 });
      await d.mover(d.page.getByRole("progressbar").last(), { pausa: 1200 });
      await d.rolar(titulo(d, "Ocupação por dia da semana e hora"));
      await d.mover(titulo(d, "Ocupação por dia da semana e hora"), { pausa: 2500 });
    },
  },
  {
    id: "v6-c9",
    perfil: "gestao",
    preparar: relatorio,
    acoes: async (d) => {
      await d.mover(d.page.getByRole("heading").first(), { pausa: 1500 });
    },
  },
];
