/** Leitura do extrato OFX (B4): OFX 1.x em SGML (tags sem fechamento, como os bancos brasileiros
 * exportam) e OFX 2 em XML. Só o que a conciliação usa: conta, período, saldo final e as linhas. */

export type LinhaOfx = { fitid: string; data: string; valorCentavos: number; descricao: string | null; documento: string | null };
export type ExtratoOfx = {
  ok: true;
  conta: { banco: string | null; agencia: string | null; conta: string | null };
  inicio: string | null;
  fim: string | null;
  saldoFinalCentavos: number | null;
  saldoData: string | null;
  linhas: LinhaOfx[];
};

/** Bytes do arquivo → texto. O cabeçalho SGML diz CHARSET:1252 na maioria dos bancos. */
export function decodificarOfx(bytes: Uint8Array): string {
  const cabeca = new TextDecoder("latin1").decode(bytes.slice(0, 400));
  const charset = /CHARSET:\s*(1252|ISO-8859-1|8859-1)/i.test(cabeca) || /encoding="(windows-1252|iso-8859-1)"/i.test(cabeca);
  return new TextDecoder(charset ? "windows-1252" : "utf-8").decode(bytes);
}

const ENTIDADES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };

/** Valor de uma tag dentro de um trecho: vai até o próximo "<" ou fim de linha (serve para SGML e XML). */
function tag(trecho: string, nome: string): string | null {
  const m = new RegExp(`<${nome}>([^<\\r\\n]*)`, "i").exec(trecho);
  if (!m) return null;
  const v = m[1].replace(/&(amp|lt|gt|quot|apos);/g, (e) => ENTIDADES[e]).trim();
  return v || null;
}

/** "20261205100000[-3:BRT]" → "2026-12-05". */
function data(v: string | null): string | null {
  const m = v && /^(\d{4})(\d{2})(\d{2})/.exec(v);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** "-1000.00", "2.350,50", "-12.9" → centavos, sem passar por número com vírgula flutuante. */
export function valorOfx(v: string | null): number | null {
  if (!v) return null;
  let s = v.replace(/\s/g, "");
  const sinal = s.startsWith("-") ? -1 : 1;
  s = s.replace(/^[+-]/, "");
  // O último separador é o decimal; os outros são milhar.
  const ult = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  let inteiro = s;
  let frac = "";
  if (ult >= 0 && s.length - ult - 1 <= 2) {
    inteiro = s.slice(0, ult);
    frac = s.slice(ult + 1);
  }
  inteiro = inteiro.replace(/[.,]/g, "");
  if (!/^\d+$/.test(inteiro || "0") || !/^\d{0,2}$/.test(frac)) return null;
  const c = Number(inteiro || "0") * 100 + Number(frac.padEnd(2, "0") || "0");
  return Number.isSafeInteger(c) ? sinal * c : null;
}

export function lerOfx(texto: string): ExtratoOfx | { ok: false; erro: string } {
  if (!/<OFX>/i.test(texto)) return { ok: false, erro: "Não parece um extrato OFX." };
  const blocos = texto.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi) ?? [];
  if (!blocos.length) return { ok: false, erro: "O arquivo não tem lançamentos de extrato (STMTTRN)." };

  const linhas: LinhaOfx[] = [];
  const vistos = new Map<string, number>();
  for (let i = 0; i < blocos.length; i++) {
    const b = blocos[i];
    const bruto = tag(b, "TRNAMT");
    const valor = valorOfx(bruto);
    if (valor === null) return { ok: false, erro: `Lançamento ${i + 1} com valor ilegível: ${bruto ?? "(vazio)"}` };
    const dia = data(tag(b, "DTPOSTED"));
    if (!dia) return { ok: false, erro: `Lançamento ${i + 1} sem data.` };
    const descricao = [tag(b, "NAME"), tag(b, "MEMO")].filter(Boolean).join(" · ") || null;
    let fitid = tag(b, "FITID");
    if (!fitid) {
      // Sem FITID: data|valor|descrição + ordem entre iguais. Reimportar o mesmo arquivo dá o mesmo id.
      const base = `${dia}|${valor}|${descricao ?? ""}`;
      const n = (vistos.get(base) ?? 0) + 1;
      vistos.set(base, n);
      fitid = `sem-fitid:${base}|${n}`.slice(0, 200);
    }
    linhas.push({ fitid: fitid.slice(0, 200), data: dia, valorCentavos: valor, descricao: descricao?.slice(0, 300) ?? null, documento: tag(b, "CHECKNUM") ?? tag(b, "REFNUM") });
  }

  const saldo = /<LEDGERBAL>([\s\S]*?)(<\/LEDGERBAL>|<AVAILBAL>|<\/STMTRS>)/i.exec(texto)?.[1] ?? "";
  return {
    ok: true,
    conta: { banco: tag(texto, "BANKID"), agencia: tag(texto, "BRANCHID"), conta: tag(texto, "ACCTID") },
    inicio: data(tag(texto, "DTSTART")),
    fim: data(tag(texto, "DTEND")),
    saldoFinalCentavos: valorOfx(tag(saldo, "BALAMT")),
    saldoData: data(tag(saldo, "DTASOF")),
    linhas,
  };
}
