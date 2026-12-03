/** Vídeo 5 — Disparos e régua automática (docs/gravacao-video-5.md). Login de gestão.
 * Muda a demo: cria o rascunho "Check-up de dezembro" (c3, nunca inicia) e liga o Pós-consulta da régua (c6).
 * Para regravar limpo, rode o seed de novo. As cenas c2 → c4 seguem na mesma página, sem recarregar. */
import type { Cena, Diretor } from "../gravar";

const PERFIL = "gestao" as const;
const disparos = (d: Diretor) => d.ir("/clinic/disparos");
const titulo = (d: Diretor, t: string | RegExp) => d.page.getByRole("heading", { name: t }).first();
/** Seção no meio da tela, antes de gravar (o topo tem uma barra fixa que cobriria o título). */
const relatorioEm = (alvo: (d: Diretor) => ReturnType<Diretor["texto"]>) => async (d: Diretor) => {
  await d.ir("/clinic/relatorio");
  const l = alvo(d);
  await l.waitFor({ state: "visible", timeout: 60_000 });
  await l.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await d.pausa(600);
};
/** 9 pacientes da demo (telefones 5500900000xx): 6 com aceite de marketing, 3 sem. */
const LISTA = ["Mariana Alves", "João Pereira", "Fernanda Costa", "Ricardo Gomes", "Patrícia Rocha", "Lucas Martins", "Camila Ribeiro", "André Carvalho", "Juliana Freitas"]
  .map((n, i) => `5500900000${String(i).padStart(2, "0")},${n}`)
  .join("\n");
/** Select nativo: o cursor vai até ele e a opção é escolhida sem abrir a lista do sistema (que não sai no vídeo). */
async function escolher(d: Diretor, select: ReturnType<Diretor["texto"]>, rotulo: string | RegExp) {
  await d.mover(select, { pausa: 400 });
  const opcoes = await select.locator("option").allTextContents();
  const alvo = opcoes.find((o) => (typeof rotulo === "string" ? o === rotulo : rotulo.test(o)));
  if (!alvo) throw new Error(`Opção ${rotulo} não existe: ${opcoes.join(" | ")}`);
  await select.selectOption({ label: alvo });
  await d.pausa(700);
}

export const cenas: Cena[] = [
  {
    id: "v5-c1",
    perfil: PERFIL,
    preparar: async (d) => {
      await disparos(d);
      await d.texto(/Concluídas \(\d+\)/).waitFor({ timeout: 60_000 });
      await d.pausa(800);
    },
    acoes: async (d) => {
      await d.clicar(d.texto(/Concluídas \(\d+\)/), { pausa: 900 });
      await d.mover(titulo(d, "Check-up de novembro"), { pausa: 1500 });
      await d.mover(d.texto("Enviadas"), { pausa: 1500 });
    },
  },
  {
    id: "v5-c2",
    perfil: PERFIL,
    preparar: disparos,
    acoes: async (d) => {
      await d.clicar(d.page.getByRole("button", { name: "Nova campanha" }), { pausa: 700 });
      await d.digitar(d.page.getByRole("textbox", { name: /Nome da campanha/ }), "Check-up de dezembro");
      const lista = d.page.getByRole("textbox", { name: /Lista de contatos/ });
      await d.clicar(lista, { pausa: 200 });
      await lista.fill(LISTA);
      await d.pausa(900);
      await d.clicar(d.page.getByRole("button", { name: "Continuar" }), { pausa: 700 });
      await escolher(d, d.page.locator("#broadcast-cloud-template"), /^Checkup novembro \(/);
      await d.mover(d.texto(/^Prévia/), { pausa: 1800 });
    },
  },
  {
    id: "v5-c4b",
    perfil: PERFIL,
    acoes: async (d) => {
      await d.rolar(d.texto("Testar outros modelos (opcional)"));
      await d.mover(d.texto("Testar outros modelos (opcional)"), { pausa: 500 });
      await escolher(d, d.page.getByRole("combobox", { name: "Modelo 2 do sorteio" }), /curto/);
      await escolher(d, d.page.getByRole("combobox", { name: "Modelo 3 do sorteio" }), /pergunta/);
      await d.mover(d.page.getByText(/^Prévia: .*pergunta/).filter({ visible: true }).first(), { pausa: 1500 });
    },
  },
  {
    id: "v5-c3",
    perfil: PERFIL,
    acoes: async (d) => {
      // Criar o rascunho e montar a prévia levam ~15 s no servidor: essa espera é cortada do vídeo.
      const iniciar = d.page.getByRole("button", { name: "Iniciar Check-up de dezembro" });
      const aviso = d.texto(/não deram? consentimento/);
      await d.clicar(d.page.getByRole("button", { name: "Criar rascunho" }), { pausa: 300 });
      await d.esperar(() => iniciar.waitFor({ state: "visible", timeout: 60_000 }));
      await d.clicar(iniciar, { pausa: 300 });
      await d.esperar(() => aviso.waitFor({ state: "visible", timeout: 60_000 }));
      await d.mover(aviso, { pausa: 2500 });
    },
  },
  {
    id: "v5-c4",
    perfil: PERFIL,
    acoes: async (d) => {
      await d.clicar(d.texto("Como é o ritmo"), { pausa: 800 });
      await d.mover(d.texto(/de segunda a sexta das 9h às 17h/), { pausa: 2500 });
      await d.clicar(d.page.getByRole("dialog").getByRole("button", { name: "Cancelar" }), { pausa: 600 });
    },
  },
  {
    id: "v5-c5",
    perfil: PERFIL,
    preparar: relatorioEm((d) => titulo(d, "Campanhas de disparo")),
    acoes: async (d) => {
      await d.mover(d.texto("Check-up de novembro"), { pausa: 1000 });
      await d.mover(d.texto("Responderam"), { pausa: 1500 });
      await d.mover(d.texto("Agendaram"), { pausa: 1500 });
    },
  },
  {
    id: "v5-c5b",
    perfil: PERFIL,
    acoes: async (d) => {
      await d.rolar(d.texto(/sorteado entre os pacientes/));
      await d.mover(d.texto(/sorteado entre os pacientes/), { pausa: 1800 });
      await d.mover(d.texto(/Com menos de 30 envios/), { pausa: 2000 });
    },
  },
  {
    id: "v5-c6",
    perfil: PERFIL,
    preparar: disparos,
    acoes: async (d) => {
      await d.clicar(d.page.getByRole("button", { name: "Configurar" }), { pausa: 500 });
      await d.clicar(d.page.getByRole("button", { name: /Régua automática/ }), { pausa: 900 });
      const pos = d.page.getByRole("region", { name: "Pós-consulta" });
      await escolher(d, pos.getByRole("combobox", { name: "Modelo aprovado pela Meta" }), /^Pos consulta/);
      const dias = pos.getByRole("spinbutton");
      await d.clicar(dias, { pausa: 100 });
      await dias.selectText();
      await d.page.keyboard.type("2", { delay: 120 });
      await d.mover(pos.getByText(/Amanhã às 8h/), { pausa: 1200 });
      await d.clicar(pos.getByRole("switch", { name: "Pós-consulta" }), { pausa: 600 });
      await d.clicar(pos.getByRole("button", { name: "Salvar alterações" }), { pausa: 1500 });
    },
  },
  {
    id: "v5-c7",
    perfil: PERFIL,
    preparar: relatorioEm((d) => titulo(d, "Satisfação (NPS)")),
    acoes: async (d) => {
      await d.mover(titulo(d, "Satisfação (NPS)"), { pausa: 2500 });
    },
  },
  {
    id: "v5-c8",
    perfil: PERFIL,
    preparar: disparos,
    acoes: async (d) => {
      await d.mover(d.page.getByRole("heading", { name: "Disparos" }), { pausa: 1500 });
    },
  },
];
