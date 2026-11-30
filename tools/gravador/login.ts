/** Abre o painel numa janela para VOCÊ fazer o login da clínica demo (o script nunca vê a senha).
 * Quando a página do painel (/clinic) abrir, a sessão é salva em narracao/.auth/demo.json
 * e o gravador passa a usá-la. A sessão dura 12 h: repita no dia de cada gravação.
 *
 * Uso (em tools/gravador): npm run login */
import { dirname } from "path";
import { BASE_URL, SESSAO, abrirNavegador, garantirPasta, novoContexto } from "./comum";

const browser = await abrirNavegador({ visivel: true });
const context = await novoContexto(browser, false);
const page = await context.newPage();
await page.goto(`${BASE_URL}/entrar`);
console.log("Faça o login com a conta da clínica demo (ana@clinicavida.demo) na janela que abriu…");
await page.waitForURL(/\/clinic(\/|$|\?)/, { timeout: 10 * 60_000 });
await page.waitForLoadState("networkidle").catch(() => {});
const texto = await page.locator("body").innerText();
if (!/Cl[ií]nica Vida/i.test(texto)) {
  console.warn("⚠️  Não encontrei 'Clínica Vida' na tela. Confira se entrou na clínica DEMO antes de gravar.");
}
garantirPasta(dirname(SESSAO));
await context.storageState({ path: SESSAO });
console.log(`✅ Sessão salva em ${SESSAO}`);
await browser.close();
