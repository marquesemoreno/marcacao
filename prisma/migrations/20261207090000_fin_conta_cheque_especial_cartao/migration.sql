-- 1e: cheque especial (conta corrente) e dados do cartão de crédito. Tudo opcional.
ALTER TABLE "fin_contas_bancarias"
  ADD COLUMN "cheque_especial_limite_centavos" BIGINT,
  ADD COLUMN "cheque_especial_taxa_bp" INTEGER,
  ADD COLUMN "cartao_fechamento_dia" INTEGER,
  ADD COLUMN "cartao_vencimento_dia" INTEGER,
  ADD COLUMN "cartao_conta_pagamento_id" TEXT;

ALTER TABLE "fin_contas_bancarias"
  ADD CONSTRAINT "fin_contas_bancarias_cartao_conta_pagamento_id_fkey"
  FOREIGN KEY ("cartao_conta_pagamento_id") REFERENCES "fin_contas_bancarias"("id") ON DELETE SET NULL ON UPDATE CASCADE;
