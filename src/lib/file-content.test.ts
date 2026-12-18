import { describe, expect, it } from "vitest";
import { checkFileContent, readLimited, sniffFileType, storedContentType } from "./file-content";

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...Buffer.from(p, "latin1")] : p)));

const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0], "....JFIF");
const PNG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "....IHDR");
const GIF = bytes("GIF89a......");
const WEBP = bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 ");
const PDF = bytes("%PDF-1.7\n....");
const ZIP = bytes([0x50, 0x4b, 0x03, 0x04], "........");
const OLE = bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], "....");
const WEBM = bytes([0x1a, 0x45, 0xdf, 0xa3], "........");
const OGG = bytes("OggS........");
const MP4 = bytes([0, 0, 0, 0x20], "ftypM4A .....");
const MP3 = bytes("ID3", [4, 0, 0], ".......");
const WAV = bytes("RIFF", [0, 0, 0, 0], "WAVEfmt ");
const AMR = bytes("#!AMR\n......");
const HTML = bytes("  <!DOCTYPE html><script>alert(1)</script>");
const SVG = bytes([0xef, 0xbb, 0xbf], "<svg xmlns='http://www.w3.org/2000/svg' onload='x()'/>");
const EXE = bytes("MZ", [0x90, 0], "........");

describe("sniffFileType", () => {
  it.each([
    [JPEG, "image/jpeg"],
    [PNG, "image/png"],
    [GIF, "image/gif"],
    [WEBP, "image/webp"],
    [PDF, "application/pdf"],
    [ZIP, "application/zip"],
    [OLE, "application/x-ole-storage"],
    [WEBM, "video/webm"],
    [OGG, "audio/ogg"],
    [MP4, "video/mp4"],
    [MP3, "audio/mpeg"],
    [WAV, "audio/wav"],
    [AMR, "audio/amr"],
    [HTML, "text/markup"],
    [SVG, "text/markup"],
    [EXE, "application/x-msdownload"],
  ])("reconhece pelo conteúdo (%#)", (b, type) => {
    expect(sniffFileType(b)).toBe(type);
  });

  it("devolve null quando não reconhece", () => {
    expect(sniffFileType(bytes("só um texto qualquer"))).toBeNull();
    expect(sniffFileType(new Uint8Array())).toBeNull();
  });
});

describe("checkFileContent (arquivo que a equipe envia)", () => {
  it("aceita quando o conteúdo bate com o tipo declarado", () => {
    expect(checkFileContent("image/jpeg", JPEG)).toEqual({ ok: true, contentType: "image/jpeg" });
    expect(checkFileContent("image/png", PNG).ok).toBe(true);
    expect(checkFileContent("application/pdf", PDF).ok).toBe(true);
    expect(checkFileContent("application/vnd.openxmlformats-officedocument.wordprocessingml.document", ZIP).ok).toBe(true);
    expect(checkFileContent("application/vnd.ms-excel", OLE).ok).toBe(true);
    expect(checkFileContent("audio/webm;codecs=opus", WEBM)).toEqual({ ok: true, contentType: "audio/webm" });
    expect(checkFileContent("audio/mp4", MP4).ok).toBe(true);
    expect(checkFileContent("audio/ogg; codecs=opus", OGG).ok).toBe(true);
    expect(checkFileContent("audio/mpeg", MP3).ok).toBe(true);
  });

  it("aceita imagem com a extensão trocada (PNG declarado como JPEG) e guarda o tipo real", () => {
    expect(checkFileContent("image/jpeg", PNG)).toEqual({ ok: true, contentType: "image/png" });
  });

  it("recusa quando o conteúdo não é o que o tipo diz", () => {
    expect(checkFileContent("application/pdf", HTML).ok).toBe(false);
    expect(checkFileContent("image/png", SVG).ok).toBe(false);
    expect(checkFileContent("image/jpeg", EXE).ok).toBe(false);
    expect(checkFileContent("application/pdf", JPEG).ok).toBe(false);
    expect(checkFileContent("audio/webm", PDF).ok).toBe(false);
    expect(checkFileContent("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", EXE).ok).toBe(false);
  });

  it("recusa HTML/SVG/executável mesmo com tipo declarado sem conferência", () => {
    expect(checkFileContent("text/plain", HTML).ok).toBe(false);
    expect(checkFileContent("image/svg+xml", SVG).ok).toBe(false);
    expect(checkFileContent("application/octet-stream", EXE).ok).toBe(false);
  });

  it("mensagem de erro em português, sem detalhe técnico", () => {
    const r = checkFileContent("application/pdf", JPEG);
    expect(r.ok === false && r.error).toMatch(/não parece/);
    const html = checkFileContent("application/pdf", HTML);
    expect(html.ok === false && html.error).toMatch(/não pode ser enviado/);
  });
});

describe("storedContentType (arquivo que chega do paciente: nunca recusa)", () => {
  it("mantém o tipo de quem mandou quando é seguro", () => {
    expect(storedContentType("image/jpeg", JPEG)).toBe("image/jpeg");
    expect(storedContentType("audio/ogg; codecs=opus", OGG)).toBe("audio/ogg");
    expect(storedContentType("text/vcard", bytes("BEGIN:VCARD"))).toBe("text/vcard");
  });

  it("HTML, SVG ou executável vira download (não abre no navegador)", () => {
    expect(storedContentType("text/html", HTML)).toBe("application/octet-stream");
    expect(storedContentType("image/png", SVG)).toBe("application/octet-stream");
    expect(storedContentType("image/svg+xml", PNG)).toBe("application/octet-stream");
    expect(storedContentType("application/pdf", EXE)).toBe("application/octet-stream");
  });
});

describe("readLimited", () => {
  const streamOf = (chunks: number[]) =>
    new Response(new ReadableStream({ start(c) { for (const n of chunks) c.enqueue(new Uint8Array(n)); c.close(); } }));

  it("devolve os bytes quando cabem no limite", async () => {
    expect((await readLimited(streamOf([3, 4]), 10)).byteLength).toBe(7);
  });
  it("para de ler quando passa do limite, mesmo sem Content-Length", async () => {
    await expect(readLimited(streamOf([6, 6]), 10)).rejects.toThrow(/maior que o limite/);
  });
  it("recusa logo pelo Content-Length declarado", async () => {
    const res = new Response("x", { headers: { "content-length": "999" } });
    await expect(readLimited(res, 10)).rejects.toThrow(/maior que o limite/);
  });
});
