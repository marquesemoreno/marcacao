/** Abre o painel numa janela para VOCÊ fazer o login da clínica demo (o script nunca vê a senha).
 * Quando a página do painel (/clinic) abrir, a sessão é salva em narracao/.auth/demo.json
 * e o gravador passa a usá-la. A sessão dura 12 h: repita no dia de cada gravação.
 *
 * Uso (em tools/gravador): npm run login            → recepção (ana@clinicavida.demo)
 *                           npm run login -- gestao  → gestão (demo@clinicavida.demo) */
import { dirname } from "path";
import { BASE_URL, EMAIL_PERFIL, abrirNavegador, garantirPasta, novoContexto, sessaoDe, type Perfil } from "./comum";

const perfil: Perfil = process.argv[2] === "gestao" ? "gestao" : "recepcao";
const SESSAO = sessaoDe(perfil);

const browser = await abrirNavegador({ visivel: true });
const context = await novoContexto(browser, null);
const page = await context.newPage();
await page.goto(`${BASE_URL}/entrar`);
console.log(`Faça o login com ${EMAIL_PERFIL[perfil]} na janela que abriu…`);
await page.waitForURL(/\/clinic(\/|$|\?)/, { timeout: 10 * 60_000 });
await page.waitForLoadState("networkidle").catch(() => {});
const texto = await page.locator("body").innerText();
if (!/Cl[ií]nica Vida|\bCV\b/.test(texto)) {
  console.warn("⚠️  Não encontrei 'Clínica Vida' na tela. Confira se entrou na clínica DEMO antes de gravar.");
}
garantirPasta(dirname(SESSAO));
await context.storageState({ path: SESSAO });
console.log(`✅ Sessão salva em ${SESSAO}`);
await browser.close();
