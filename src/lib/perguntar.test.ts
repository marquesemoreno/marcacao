import { afterEach, describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { confirmar, estadoAtual, ouvir, pedirTexto, responder } from "./perguntar";

afterEach(() => responder(null));

describe("perguntar", () => {
  it("confirmar: só o botão de confirmar libera a ação", async () => {
    const sim = confirmar({ titulo: "Apagar?", acao: "Apagar", perigo: true });
    expect(estadoAtual()).toMatchObject({ aberto: true, pedido: { titulo: "Apagar?", perigo: true } });
    responder("");
    expect(await sim).toBe(true);
    expect(estadoAtual().aberto).toBe(false);

    const nao = confirmar({ titulo: "Apagar?", acao: "Apagar" });
    responder(null);
    expect(await nao).toBe(false);
  });

  it("pedirTexto: devolve o texto sem espaços nas pontas e null no cancelar", async () => {
    const motivo = pedirTexto({ titulo: "Motivo", acao: "Estornar", campo: "Motivo" });
    responder("  lançado em dobro ");
    expect(await motivo).toBe("lançado em dobro");

    const cancelado = pedirTexto({ titulo: "Motivo", acao: "Estornar", campo: "Motivo" });
    responder(null);
    expect(await cancelado).toBeNull();
  });

  it("pergunta nova cancela a que estava aberta, sem deixar ação pendurada", async () => {
    const antiga = confirmar({ titulo: "Primeira", acao: "Ok" });
    const nova = confirmar({ titulo: "Segunda", acao: "Ok" });
    expect(await antiga).toBe(false);
    responder("");
    expect(await nova).toBe(true);
  });

  it("avisa quem desenha a janela a cada mudança", () => {
    let vezes = 0;
    const parar = ouvir(() => vezes++);
    void confirmar({ titulo: "x", acao: "Ok" });
    responder(null);
    parar();
    void confirmar({ titulo: "y", acao: "Ok" });
    expect(vezes).toBe(2);
  });
});

/** Telas que já usam a janela do painel: confirm/prompt/alert do navegador não voltam. */
const MIGRADAS = ["src/app/(financeiro)", "src/components/clinic/financeiro", "src/components/clinic/bi"];
const AINDA_NATIVAS = ["rooms-editor.tsx"];

it("Financeiro não usa janela nativa, e toda pergunta é esperada com await", () => {
  const arquivos = (p: string): string[] => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => arquivos(join(p, f))) : [p]);
  const erros = MIGRADAS.flatMap(arquivos)
    .filter((f) => /\.tsx?$/.test(f) && !AINDA_NATIVAS.some((n) => f.endsWith(n)))
    .flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .flatMap((l, i) => (/(^|[^\w.])(window\.)?(confirm|prompt|alert)\(/.test(l) || /(?<!await )\b(confirmar|pedirTexto|pedirCodigo2fa)\(/.test(l) ? [`${f}:${i + 1} ${l.trim()}`] : [])),
    );
  expect(erros).toEqual([]);
});
