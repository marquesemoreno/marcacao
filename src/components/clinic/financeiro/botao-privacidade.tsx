"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { ATRIBUTO_PRIVACIDADE, CHAVE_PRIVACIDADE, gravarPrivacidade, lerPrivacidade } from "@/lib/fin/privacidade";

/** Modo privacidade: borra os valores do Financeiro (vale neste navegador até desligar). */
export function BotaoPrivacidade() {
  const [ligado, setLigado] = useState(false);
  useEffect(() => {
    let salvo = false;
    try {
      salvo = lerPrivacidade(window.localStorage.getItem(CHAVE_PRIVACIDADE));
    } catch {}
    setLigado(salvo);
  }, []);
  useEffect(() => {
    const html = document.documentElement;
    if (ligado) html.setAttribute(ATRIBUTO_PRIVACIDADE, "on");
    else html.removeAttribute(ATRIBUTO_PRIVACIDADE);
  }, [ligado]);
  const alternar = () =>
    setLigado((v) => {
      try {
        window.localStorage.setItem(CHAVE_PRIVACIDADE, gravarPrivacidade(!v));
      } catch {}
      return !v;
    });
  const Icone = ligado ? EyeOff : Eye;
  return (
    <button
      type="button"
      onClick={alternar}
      aria-pressed={ligado}
      title={ligado ? "Mostrar os valores" : "Borrar os valores (para mostrar a tela a alguém)"}
      className={`inline-flex h-9 items-center gap-2 rounded-full px-4 text-sm font-medium ${ligado ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900" : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"}`}
    >
      <Icone className="h-4 w-4" aria-hidden />
      {ligado ? "Valores ocultos" : "Ocultar valores"}
    </button>
  );
}
