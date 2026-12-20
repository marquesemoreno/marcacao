"use client";

import { errorMessage } from "@/lib/error-message";
import React, { useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { registerAffiliatePaymentAction } from "@/actions/affiliates";
import { formatCurrency } from "@/lib/format";

const field =
  "mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";

interface AffiliatePaymentModalProps {
  affiliateId: string;
  affiliateName: string;
  availableBalance: number;
  totalEarned: number;
  totalPaid: number;
  pixKey: string;
  pixType: string;
  onClose: () => void;
}

export function AffiliatePaymentModal({
  affiliateId,
  affiliateName,
  availableBalance,
  totalEarned,
  totalPaid,
  pixKey,
  pixType,
  onClose,
}: AffiliatePaymentModalProps) {
  const [amount, setAmount] = useState(availableBalance.toString());
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      toast.error("Informe um valor válido maior que zero.");
      return;
    }

    setIsSubmitting(true);
    try {
      await registerAffiliatePaymentAction(affiliateId, parsedAmount, notes);
      toast.success(`Pagamento PIX de ${formatCurrency(parsedAmount)} registrado com sucesso!`);
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, "Falha ao registrar pagamento PIX."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !isSubmitting && onClose()}>
      <DialogContent showCloseButton={false} className="p-5 sm:max-w-md">
        <div>
          <DialogTitle>Registrar pagamento PIX</DialogTitle>
          <DialogDescription className="mt-1">{affiliateName}</DialogDescription>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <dl className="space-y-2 rounded-xl bg-slate-100/70 p-3.5 text-sm dark:bg-white/5">
            <Row label={`Chave PIX (${pixType})`} value={pixKey} />
            <Row label="Comissão liberada" value={formatCurrency(totalEarned)} />
            <Row label="Já pago" value={formatCurrency(totalPaid)} />
            <Row label="Saldo a pagar" value={formatCurrency(availableBalance)} strong />
          </dl>

          <label className="block text-sm font-medium">
            Valor do repasse (R$)
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={`${field} tabular-nums`}
              required
            />
          </label>

          <label className="block text-sm font-medium">
            Observação ou comprovante (opcional)
            <input
              type="text"
              placeholder="Ex.: transferência PIX banco X, ID 12345"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={field}
            />
          </label>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="inline-flex h-9 items-center rounded-full bg-slate-100 px-4 text-sm font-medium hover:bg-slate-200 disabled:opacity-50 dark:bg-white/10 dark:hover:bg-white/15"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex h-9 items-center rounded-full bg-emerald-600 px-4 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {isSubmitting ? "Registrando..." : "Confirmar repasse"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-slate-600 dark:text-slate-400">{label}</dt>
      <dd className={`min-w-0 break-all text-right tabular-nums ${strong ? "font-semibold text-emerald-700 dark:text-emerald-400" : "font-medium"}`}>{value}</dd>
    </div>
  );
}
