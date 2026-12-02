-- Conta "Banco a identificar" (conta de espera): uma por empresa, criada pelo sistema na
-- primeira vez que a conciliação manda uma linha sem dono para ela.
ALTER TABLE "fin_contas_bancarias" DROP CONSTRAINT "fin_contas_bancarias_tipo_check";
ALTER TABLE "fin_contas_bancarias" ADD CONSTRAINT "fin_contas_bancarias_tipo_check" CHECK ("tipo" IN ('CORRENTE','POUPANCA','CAIXA_FISICO','ADQUIRENTE','APLICACAO','CARTAO_CREDITO','ESPERA'));
CREATE UNIQUE INDEX "fin_contas_bancarias_espera_key" ON "fin_contas_bancarias" ("entidade_id") WHERE "tipo" = 'ESPERA';
