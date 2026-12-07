"use client";

import { useState } from "react";
import { CircleHelp } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AJUDA_COMUM, type AjudaPagina } from "./ajuda";

/** "Como funciona": abre o que a página faz, cada botão e as regras que valem nela. */
export function BotaoAjuda({ titulo, ajuda }: { titulo: string; ajuda: AjudaPagina }) {
  const [aberto, setAberto] = useState(false);
  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="inline-flex h-9 items-center gap-2 rounded-full bg-slate-100 px-4 text-sm font-medium text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
      >
        <CircleHelp className="h-4 w-4" aria-hidden />
        Como funciona
      </button>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Como funciona: {titulo}</DialogTitle>
          <DialogDescription>{ajuda.resumo}</DialogDescription>
        </DialogHeader>
        <section aria-labelledby="ajuda-botoes" className="space-y-2">
          <h3 id="ajuda-botoes" className="text-sm font-semibold">
            Botões e funções
          </h3>
          <dl className="space-y-2 text-sm">
            {[...ajuda.itens, ...AJUDA_COMUM].map((i) => (
              <div key={i.nome}>
                <dt className="font-medium">{i.nome}</dt>
                <dd className="text-slate-600 dark:text-slate-400">{i.texto}</dd>
              </div>
            ))}
          </dl>
        </section>
        {ajuda.regras.length > 0 && (
          <section aria-labelledby="ajuda-regras" className="space-y-2">
            <h3 id="ajuda-regras" className="text-sm font-semibold">
              Regras que valem aqui
            </h3>
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-400">
              {ajuda.regras.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
