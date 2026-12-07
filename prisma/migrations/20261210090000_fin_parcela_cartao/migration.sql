-- 2d: compra no cartão de crédito da empresa; a parcela guarda o cartão e vence com a fatura.
ALTER TABLE "fin_parcelas" ADD COLUMN "cartao_id" TEXT;
CREATE INDEX "fin_parcelas_cartao_id_idx" ON "fin_parcelas"("cartao_id");
ALTER TABLE "fin_parcelas" ADD CONSTRAINT "fin_parcelas_cartao_id_fkey" FOREIGN KEY ("cartao_id") REFERENCES "fin_contas_bancarias"("id") ON DELETE SET NULL ON UPDATE CASCADE;
