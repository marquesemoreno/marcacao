import { describe, expect, it } from "vitest";
import { blocoMemoria, memoriaRelevante, type NotaMemoria } from "./clinic-memoria";

const n = (p: Partial<NotaMemoria> & { id: string; titulo: string }): NotaMemoria => ({ tipo: "PROCESSO", conteudo: "", atualizadoEm: "2026-12-01", ...p });

const notas = [
  n({ id: "1", titulo: "Encaixe de retorno", conteudo: "Retorno até 30 dias não cobra; encaixe só com o Dr. Paulo às sextas.", tipo: "DECISAO", atualizadoEm: "2026-11-10" }),
  n({ id: "2", titulo: "Contrato Unimed", conteudo: "Reajuste anual em março; glosa contestar em 30 dias.", tipo: "CONTRATO", atualizadoEm: "2026-10-01" }),
  n({ id: "3", titulo: "Abertura do caixa", conteudo: "Conferir troco de R$ 200 e assinar o livro.", atualizadoEm: "2026-12-01" }),
];

describe("memoriaRelevante", () => {
  it("põe primeiro a nota com mais palavras da pergunta, sem acento e sem caixa", () => {
    const r = memoriaRelevante(notas, "o RETORNO do paciente com 20 dias é cobrado?", 5_000);
    expect(r[0].id).toBe("1");
  });

  it("acha pelo título também (contrato da unimed)", () => {
    const r = memoriaRelevante(notas, "quando é o reajuste da unimed", 5_000);
    expect(r[0].id).toBe("2");
  });

  it("depois das que batem, completa com as mais recentes até o limite de caracteres", () => {
    const r = memoriaRelevante(notas, "unimed", 5_000);
    expect(r.map((x) => x.id)).toEqual(["2", "3", "1"]);
  });

  it("respeita o limite: nunca passa do tamanho e não corta nota pela metade", () => {
    const tamanho = (x: NotaMemoria) => x.titulo.length + x.conteudo.length;
    const r = memoriaRelevante(notas, "retorno", tamanho(notas[0]) + 10);
    expect(r.map((x) => x.id)).toEqual(["1"]);
  });

  it("sem pergunta: as mais recentes", () => {
    expect(memoriaRelevante(notas, "", 5_000).map((x) => x.id)).toEqual(["3", "1", "2"]);
  });
});

describe("blocoMemoria", () => {
  it("vazio sem notas; com notas, tipo e título em cada linha", () => {
    expect(blocoMemoria([])).toBe("");
    const b = blocoMemoria([notas[0]]);
    expect(b).toContain("[Decisão] Encaixe de retorno (atualizada em 10/11/2026): Retorno até 30 dias");
  });
});
