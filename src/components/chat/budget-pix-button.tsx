"use client";

import { useState } from "react";
import { toast } from "sonner";
import { createBudgetPix } from "@/actions/budget-followup";
import { parsePixValue, withPix } from "@/lib/budget-pix";

const button =
  "h-8 rounded-md px-3 text-sm font-medium text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/50 disabled:opacity-50";

/** "Incluir Pix": pede o valor (o do orçamento ou só a entrada) e põe o copia e cola na mensagem,
 * que a recepção ainda revisa antes de enviar. */
export function BudgetPixButton({
  conversationId,
  value,
  disabled,
  onInsert,
}: {
  conversationId: string;
  value: number | null;
  disabled?: boolean;
  onInsert: (apply: (text: string) => string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState(value ? value.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : "");
  const [busy, setBusy] = useState(false);

  async function insert() {
    const centavos = parsePixValue(raw);
    if (centavos === null) return void toast.error("Digite um valor válido, de até R$ 100 mil. Ex.: 150,00.");
    setBusy(true);
    const r = await createBudgetPix(conversationId, centavos).catch(() => ({ ok: false as const, error: "Não foi possível gerar o Pix." }));
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    onInsert((text) => withPix(text, centavos, r.code));
    setOpen(false);
  }

  if (!open)
    return (
      <button type="button" disabled={disabled} onClick={() => setOpen(true)} className={button}>
        Incluir Pix
      </button>
    );
  return (
    <div className="flex items-center gap-1">
      <label className="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-400">
        Valor do Pix (R$)
        <input
          autoFocus
          inputMode="decimal"
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !busy) {
              e.preventDefault();
              insert();
            }
          }}
          placeholder="150,00"
          className="h-8 w-28 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-sm tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/50"
        />
      </label>
      <button type="button" disabled={busy || disabled} onClick={insert} className={button}>
        {busy ? "Gerando…" : "Incluir"}
      </button>
      <button type="button" disabled={busy} onClick={() => setOpen(false)} className={button}>
        Cancelar
      </button>
    </div>
  );
}
