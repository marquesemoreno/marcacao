/** Leitura de boleto por algoritmo (B3): linha digitável ou código de barras, sem IA.
 * Bancário (47 dígitos na linha, 44 no código): banco, valor e vencimento pelo fator,
 * dígitos do campo (módulo 10) e geral (módulo 11). Arrecadação/consumo (48 na linha,
 * começa com 8): valor quando o 3º dígito diz "valor efetivo"; vencimento não é padrão,
 * então não inventamos. */

export type Boleto = {
  ok: true;
  tipo: "BANCARIO" | "ARRECADACAO";
  linha: string;
  codigoBarras: string;
  banco: string | null;
  valorCentavos: number | null;
  vencimento: string | null;
};
export type BoletoErro = { ok: false; erro: string };

const so = (s: string) => s.replace(/\D/g, "");

export function mod10(num: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = num.length - 1; i >= 0; i--) {
    let p = Number(num[i]) * peso;
    if (p > 9) p = Math.floor(p / 10) + (p % 10);
    soma += p;
    peso = peso === 2 ? 1 : 2;
  }
  return (10 - (soma % 10)) % 10;
}

/** Módulo 11 com pesos 2..9 da direita. `bancario`: resto 0, 10 ou 11 vira 1 (DV geral do
 * boleto). Arrecadação: resto 0 ou 1 vira 0. */
export function mod11(num: string, bancario: boolean): number {
  let soma = 0;
  let peso = 2;
  for (let i = num.length - 1; i >= 0; i--) {
    soma += Number(num[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  if (bancario) {
    const dv = 11 - resto;
    return dv === 0 || dv === 10 || dv === 11 ? 1 : dv;
  }
  return resto === 0 || resto === 1 ? 0 : 11 - resto;
}

const DIA = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const somaDias = (base: string, dias: number) => ymd(new Date(Date.parse(`${base}T00:00:00Z`) + dias * DIA));

/** Fator 1000–9999. O ciclo antigo (base 07/10/1997) acabou em 21/02/2025 (fator 9999);
 * em 22/02/2025 o fator voltou a 1000. Fica a data dos dois ciclos mais perto de hoje. */
export function vencimentoDoFator(fator: number, hoje: string = ymd(new Date())): string | null {
  if (!fator) return null;
  const antigo = somaDias("1997-10-07", fator);
  if (fator < 1000) return antigo;
  const novo = somaDias("2025-02-22", fator - 1000);
  const h = Date.parse(`${hoje}T00:00:00Z`);
  return Math.abs(Date.parse(`${antigo}T00:00:00Z`) - h) <= Math.abs(Date.parse(`${novo}T00:00:00Z`) - h) ? antigo : novo;
}

function bancarioDoCodigo(cod: string, hoje?: string): Boleto | BoletoErro {
  const semDv = cod.slice(0, 4) + cod.slice(5);
  if (mod11(semDv, true) !== Number(cod[4])) return { ok: false, erro: "Dígito geral do boleto não confere: confira os números." };
  const livre = cod.slice(19);
  const c1 = cod.slice(0, 4) + livre.slice(0, 5);
  const c2 = livre.slice(5, 15);
  const c3 = livre.slice(15, 25);
  const linha = `${c1}${mod10(c1)}${c2}${mod10(c2)}${c3}${mod10(c3)}${cod[4]}${cod.slice(5, 19)}`;
  const valor = Number(cod.slice(9, 19));
  return {
    ok: true,
    tipo: "BANCARIO",
    linha,
    codigoBarras: cod,
    banco: cod.slice(0, 3),
    valorCentavos: valor > 0 ? valor : null,
    vencimento: vencimentoDoFator(Number(cod.slice(5, 9)), hoje),
  };
}

function arrecadacaoDoCodigo(cod: string): Boleto | BoletoErro {
  const id = cod[2];
  const usa10 = id === "6" || id === "7";
  if (!usa10 && id !== "8" && id !== "9") return { ok: false, erro: "Conta de consumo com identificador de valor desconhecido." };
  const dvGeral = usa10 ? mod10(cod.slice(0, 3) + cod.slice(4)) : mod11(cod.slice(0, 3) + cod.slice(4), false);
  if (dvGeral !== Number(cod[3])) return { ok: false, erro: "Dígito geral da conta não confere: confira os números." };
  const dv = (b: string) => (usa10 ? mod10(b) : mod11(b, false));
  const blocos = [0, 11, 22, 33].map((i) => cod.slice(i, i + 11));
  const linha = blocos.map((b) => `${b}${dv(b)}`).join("");
  const efetivo = id === "6" || id === "8";
  const valor = Number(cod.slice(4, 15));
  return { ok: true, tipo: "ARRECADACAO", linha, codigoBarras: cod, banco: null, valorCentavos: efetivo && valor > 0 ? valor : null, vencimento: null };
}

/** `hoje` (AAAA-MM-DD) decide o ciclo do fator de vencimento. */
export function lerBoleto(entrada: string, hoje?: string): Boleto | BoletoErro {
  const d = so(entrada);
  if (d.length === 44) return d[0] === "8" ? arrecadacaoDoCodigo(d) : bancarioDoCodigo(d, hoje);
  if (d.length === 48 && d[0] === "8") {
    const id = d[2];
    const usa10 = id === "6" || id === "7";
    for (let i = 0; i < 4; i++) {
      const b = d.slice(i * 12, i * 12 + 11);
      const esperado = usa10 ? mod10(b) : mod11(b, false);
      if (esperado !== Number(d[i * 12 + 11])) return { ok: false, erro: `Dígito do bloco ${i + 1} não confere: confira os números.` };
    }
    return arrecadacaoDoCodigo([0, 12, 24, 36].map((i) => d.slice(i, i + 11)).join(""));
  }
  if (d.length === 47) {
    const campos: [string, number][] = [
      [d.slice(0, 9), Number(d[9])],
      [d.slice(10, 20), Number(d[20])],
      [d.slice(21, 31), Number(d[31])],
    ];
    for (let i = 0; i < 3; i++) if (mod10(campos[i][0]) !== campos[i][1]) return { ok: false, erro: `Dígito do campo ${i + 1} não confere: confira os números.` };
    const cod = d.slice(0, 4) + d[32] + d.slice(33, 47) + d.slice(4, 9) + d.slice(10, 20) + d.slice(21, 31);
    return bancarioDoCodigo(cod, hoje);
  }
  return { ok: false, erro: "A linha digitável tem 47 dígitos (boleto de banco) ou 48 (conta de consumo); o código de barras, 44." };
}

/** Procura no texto (lido da foto ou do PDF) uma linha digitável que feche os dígitos.
 * Junta grupos de números separados por espaço, ponto ou hífen. */
export function acharLinhaDigitavel(texto: string, hoje?: string): Boleto | null {
  const linhas = texto.split(/\n/);
  const candidatos: string[] = [];
  for (const l of linhas) {
    for (const m of l.matchAll(/\d[\d.\s-]{42,70}\d/g)) candidatos.push(so(m[0]));
  }
  candidatos.push(...(texto.match(/\d{44,48}/g) ?? []));
  // Linha digitável primeiro (3–4 dígitos de conferência: acerto por acaso é raro); pode
  // vir colada a outros números, então desliza a janela.
  for (const c of candidatos) {
    for (const n of [47, 48]) {
      for (let i = 0; i + n <= c.length; i++) {
        const r = lerBoleto(c.slice(i, i + n), hoje);
        if (r.ok) return r;
      }
    }
  }
  // Código de barras só com exatamente 44 dígitos: um dígito de conferência só (1 em 11
  // de acertar por acaso) não basta para garimpar dentro de números maiores.
  for (const c of candidatos) {
    if (c.length !== 44) continue;
    const r = lerBoleto(c, hoje);
    if (r.ok) return r;
  }
  return null;
}
