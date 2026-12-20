"use client";

import { errorMessage } from "@/lib/error-message";
import React, { useState } from "react";
import { toast } from "sonner";
import { MessageSquare, Copy, Check, DollarSign, CheckCircle2, Ban, RefreshCw } from "lucide-react";
import { updateAffiliateStatusAction } from "@/actions/affiliates";
import { AffiliatePaymentModal } from "./affiliate-payment-modal";
import type { AffiliateStatus } from "@prisma/client";

const pill =
  "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 disabled:opacity-50";
const neutral = `${pill} bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15`;
const primary = `${pill} bg-emerald-600 text-white hover:bg-emerald-700`;

interface AffiliateActionsCellProps {
  affiliateId: string;
  affiliateName: string;
  phone: string;
  pixKey: string;
  pixTypeLabel: string;
  status: AffiliateStatus;
  totalEarned: number;
  totalPaid: number;
  availableBalance: number;
}

export function AffiliateActionsCell({
  affiliateId,
  affiliateName,
  phone,
  pixKey,
  pixTypeLabel,
  status,
  totalEarned,
  totalPaid,
  availableBalance,
}: AffiliateActionsCellProps) {
  const [copied, setCopied] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  const cleanPhone = phone.replace(/\D/g, "");
  const whatsappUrl = `https://wa.me/55${cleanPhone}`;

  const handleCopyPix = () => {
    navigator.clipboard.writeText(pixKey);
    setCopied(true);
    toast.success("Chave PIX copiada para a área de transferência!");
    setTimeout(() => setCopied(false), 2000);
  };

  const handleStatusChange = async (newStatus: AffiliateStatus) => {
    setIsUpdatingStatus(true);
    try {
      await updateAffiliateStatusAction(affiliateId, newStatus);
      const actionText =
        newStatus === "ACTIVE"
          ? "aprovado/reativado"
          : "suspenso";
      toast.success(`Status do marcador ${actionText} com sucesso!`);
    } catch (error) {
      toast.error(errorMessage(error, "Falha ao atualizar status do marcador."));
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 sm:col-span-2 xl:col-span-1 xl:justify-end">
      {status === "PENDING" && (
        <button type="button" disabled={isUpdatingStatus} onClick={() => handleStatusChange("ACTIVE")} className={neutral}>
          <CheckCircle2 className="size-3.5" aria-hidden />
          Aprovar
        </button>
      )}

      {status === "ACTIVE" && (
        <button
          type="button"
          disabled={isUpdatingStatus}
          onClick={() => handleStatusChange("SUSPENDED")}
          className={`${pill} text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/60`}
        >
          <Ban className="size-3.5" aria-hidden />
          Suspender
        </button>
      )}

      {status === "SUSPENDED" && (
        <button type="button" disabled={isUpdatingStatus} onClick={() => handleStatusChange("ACTIVE")} className={neutral}>
          <RefreshCw className="size-3.5" aria-hidden />
          Reativar
        </button>
      )}

      <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className={neutral}>
        <MessageSquare className="size-3.5" aria-hidden />
        WhatsApp
      </a>

      <button type="button" onClick={handleCopyPix} className={neutral} title={`Copiar chave PIX (${pixTypeLabel})`}>
        {copied ? <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
        Copiar PIX
      </button>

      <button type="button" onClick={() => setIsModalOpen(true)} className={primary}>
        <DollarSign className="size-3.5" aria-hidden />
        Registrar pagamento
      </button>

      {/* Montada só enquanto aberta: o valor sugerido é sempre o saldo atual, não o de antes do último repasse. */}
      {isModalOpen && (
        <AffiliatePaymentModal
          affiliateId={affiliateId}
          affiliateName={affiliateName}
          availableBalance={availableBalance}
          totalEarned={totalEarned}
          totalPaid={totalPaid}
          pixKey={pixKey}
          pixType={pixTypeLabel}
          onClose={() => setIsModalOpen(false)}
        />
      )}
    </div>
  );
}
