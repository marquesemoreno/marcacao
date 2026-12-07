-- 2b: forma de pagamento padrão do contato (a mesma lista da conta a pagar).
ALTER TABLE "fin_contrapartes" ADD COLUMN "forma_padrao" TEXT;
ALTER TABLE "fin_contrapartes" ADD CONSTRAINT "fin_contrapartes_forma_padrao_check" CHECK ("forma_padrao" IS NULL OR "forma_padrao" IN ('BOLETO','PIX','TRANSFERENCIA','DEBITO_AUTOMATICO','CARTAO_CREDITO','CARTAO_DEBITO','DINHEIRO'));
