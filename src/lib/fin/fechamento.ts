/** Fechar o mês com trava: as regras de quem fecha e em que ordem. A trava em si fica no banco
 * (gatilho em fin_movimentos e fin_titulo_apropriacoes), para nenhum caminho escapar. */
import { contaNaDre } from "./dre-titulos";
import { mesAnterior, mesValido } from "./pasta-mes";
import { mesMais } from "./rateio";

type Res = { ok: true } | { ok: false; erro: string };
type Base = {
  mes: string;
  papel: string;
  semEscritorio: boolean;
  fechados: string[];
};

const rotulo = (mes: string) => mes.split("-").reverse().join("/");
const plural = (n: number, um: string, varios: string) =>
  `${n} ${n === 1 ? um : varios}`;

/** Quem fecha e reabre: o sócio do escritório; sem escritório, a gestão da clínica. */
export const fechaMes = (papel: string, semEscritorio: boolean) =>
  papel === "SOCIO" || (papel === "GESTOR" && semEscritorio);

export function podeFechar(
  p: Base & { hoje: string; pendencias: { extrato: number; espera: number } },
): Res {
  if (!fechaMes(p.papel, p.semEscritorio))
    return {
      ok: false,
      erro: "Seu papel não fecha o mês: peça ao sócio do escritório.",
    };
  if (!mesValido(p.mes)) return { ok: false, erro: "Mês inválido." };
  if (p.mes >= p.hoje.slice(0, 7))
    return { ok: false, erro: `${rotulo(p.mes)} ainda não terminou.` };
  if (p.fechados.includes(p.mes))
    return { ok: false, erro: `${rotulo(p.mes)} já está fechado.` };
  const ultimo = [...p.fechados].sort().pop();
  if (ultimo && p.mes < ultimo)
    return {
      ok: false,
      erro: `${rotulo(p.mes)} é anterior a um mês já fechado: reabra os meses depois dele primeiro.`,
    };
  const antes = mesAnterior(`${p.mes}-01`);
  if (ultimo && antes !== ultimo)
    return {
      ok: false,
      erro: `Feche ${rotulo(antes)} antes de ${rotulo(p.mes)}.`,
    };
  const { extrato, espera } = p.pendencias;
  const partes = [
    extrato
      ? `${plural(extrato, "linha", "linhas")} do extrato de ${rotulo(p.mes)} sem conciliar`
      : "",
    espera
      ? `${plural(espera, "valor", "valores")} de ${rotulo(p.mes)} em Banco a identificar`
      : "",
  ].filter(Boolean);
  return partes.length
    ? { ok: false, erro: `Há ${partes.join(" e ")}.` }
    : { ok: true };
}

export function podeReabrir(p: Base & { motivo: string }): Res {
  if (!fechaMes(p.papel, p.semEscritorio))
    return {
      ok: false,
      erro: "Seu papel não reabre o mês: peça ao sócio do escritório.",
    };
  if (!p.fechados.includes(p.mes))
    return { ok: false, erro: `${rotulo(p.mes)} não está fechado.` };
  const ultimo = [...p.fechados].sort().pop()!;
  if (p.mes !== ultimo)
    return {
      ok: false,
      erro: `Reabra antes ${rotulo(ultimo)}: só o último mês fechado reabre.`,
    };
  if ((p.motivo ?? "").trim().length < 5)
    return { ok: false, erro: "Diga por que reabrir (pelo menos 5 letras)." };
  return { ok: true };
}

/** Para onde vai a parte de uma conta nova que cairia em mês fechado (o mês depois do último
 * fechado); null = não mexe. Os fechados são seguidos (fecha-se em ordem), então quem começa antes
 * do 1º fechado está em mês aberto. shortcut: conta que começa antes do 1º fechado e entra nele é
 * recusada pelo banco em vez de ajustada; mudar quando isso aparecer. */
export function mesDoAjuste(inicio: string, fechados: string[]): string | null {
  const ordem = [...fechados].sort();
  return inicio >= ordem[0] // sem mês fechado, ordem[0] é undefined e dá falso
    ? mesMais(ordem[ordem.length - 1], 1)
    : null;
}

/** A mudança de etapa tira ou põe a conta na DRE (e por isso não pode mexer em mês fechado). */
export const mudaDre = (de: string, para: string) =>
  contaNaDre(de) !== contaNaDre(para);
