/** Só leitura: abre uma página do painel com a sessão salva e grava um print + a árvore de
 * acessibilidade em narracao/explorar/, para escrever as cenas com os seletores certos.
 *
 * Uso: npx tsx explorar.ts /clinic/agenda [/clinic/inbox …]   (GRAVADOR_PERFIL=gestao para outro login) */
import { writeFileSync } from "fs";
import { join } from "path";
import { BASE_URL, NARRACAO, abrirNavegador, garantirPasta, novoContexto, type Perfil } from "./comum";

const rotas = process.argv.slice(2);
const pasta = garantirPasta(join(NARRACAO, "explorar"));
const browser = await abrirNavegador();
const context = await novoContexto(browser, (process.env.GRAVADOR_PERFIL as Perfil) ?? "recepcao");
const page = await context.newPage();
for (const rota of rotas) {
  await page.goto(`${BASE_URL}${rota}`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const nome = rota.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "raiz";
  await page.screenshot({ path: join(pasta, `${nome}.png`) });
  writeFileSync(join(pasta, `${nome}.aria.txt`), await page.locator("body").ariaSnapshot());
  console.log(`${rota} → ${page.url()} (${nome}.png / .aria.txt)`);
}
await browser.close();
