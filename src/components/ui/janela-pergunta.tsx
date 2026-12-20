"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { estadoAtual, estadoServidor, ouvir, responder, type Pedido } from "@/lib/perguntar";
import { cn } from "@/lib/utils";

/** Desenha as perguntas de src/lib/perguntar.ts. Uma só no app, no layout raiz. */
export function JanelaPergunta() {
  const { aberto, pedido } = useSyncExternalStore(ouvir, estadoAtual, estadoServidor);
  const foco = useRef<HTMLElement | null>(null);
  const rota = usePathname();
  useEffect(() => () => responder(null), [rota]);

  return (
    // Com texto digitado, um clique fora não joga fora o que a pessoa escreveu.
    <Dialog open={aberto} onOpenChange={(v) => !v && responder(null)} disablePointerDismissal={!!pedido?.campo}>
      <DialogContent showCloseButton={false} initialFocus={foco} className="rounded-2xl p-5 sm:max-w-md">
        {pedido && <Conteudo key={pedido.id} p={pedido} foco={foco} />}
      </DialogContent>
    </Dialog>
  );
}

const botao = "inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-40 dark:focus-visible:ring-offset-slate-900 sm:h-9";

function Conteudo({ p, foco }: { p: Pedido; foco: React.MutableRefObject<HTMLElement | null> }) {
  const [texto, setTexto] = useState(p.inicial ?? "");
  // Numa segunda pergunta seguida a janela já está aberta, então o foco precisa ser levado aqui.
  useEffect(() => foco.current?.focus(), [foco]);
  // No que apaga ou desfaz, o foco começa em Cancelar: um Enter sem querer não confirma.
  const alvo = p.campo ? "campo" : p.perigo ? "cancelar" : "confirmar";
  const ref = (q: typeof alvo) => (el: HTMLElement | null) => {
    if (q === alvo && el) foco.current = el;
  };

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        responder(texto);
      }}
    >
      <div className="space-y-2">
        <DialogTitle className="text-base leading-snug font-semibold text-slate-900 dark:text-slate-100">{p.titulo}</DialogTitle>
        {p.texto && <DialogDescription className="whitespace-pre-line break-words text-slate-600 dark:text-slate-300">{p.texto}</DialogDescription>}
      </div>
      {p.campo && (
        <label className="block space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
          <span>{p.campo}</span>
          <input
            ref={ref("campo")}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onFocus={(e) => e.target.select()}
            type={p.tipo === "numero" ? "number" : "text"}
            min={p.min}
            max={p.max}
            autoComplete={p.tipo === "codigo" ? "one-time-code" : "off"}
            className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-normal text-slate-900 outline-none focus-visible:border-emerald-600 focus-visible:ring-2 focus-visible:ring-emerald-600/30 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 sm:text-sm"
          />
          {p.dica && <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">{p.dica}</span>}
        </label>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button ref={ref("cancelar")} type="button" onClick={() => responder(null)} className={cn(botao, "border border-slate-200 text-slate-700 hover:bg-slate-50 focus-visible:ring-slate-400 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-white/5")}>
          {p.cancelar ?? "Cancelar"}
        </button>
        <button ref={ref("confirmar")} type="submit" disabled={!!p.campo && !p.opcional && !texto.trim()} className={cn(botao, "text-white", p.perigo ? "bg-rose-700 hover:bg-rose-800 focus-visible:ring-rose-600" : "bg-emerald-700 hover:bg-emerald-800 focus-visible:ring-emerald-600")}>
          {p.acao}
        </button>
      </div>
    </form>
  );
}
