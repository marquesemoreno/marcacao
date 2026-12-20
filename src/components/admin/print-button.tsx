"use client";

import { useEffect } from "react";
import { Printer } from "lucide-react";

export function PrintButton() {
  // No tema escuro o navegador tira o fundo ao imprimir e o texto claro some: o papel usa o claro.
  useEffect(() => {
    const raiz = document.documentElement;
    let escuro = false;
    const antes = () => {
      escuro = raiz.classList.contains("dark");
      raiz.classList.remove("dark");
    };
    const depois = () => {
      if (escuro) raiz.classList.add("dark");
    };
    window.addEventListener("beforeprint", antes);
    window.addEventListener("afterprint", depois);
    return () => {
      window.removeEventListener("beforeprint", antes);
      window.removeEventListener("afterprint", depois);
    };
  }, []);
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
    >
      <Printer className="h-4 w-4" aria-hidden /> Imprimir ou salvar em PDF
    </button>
  );
}
