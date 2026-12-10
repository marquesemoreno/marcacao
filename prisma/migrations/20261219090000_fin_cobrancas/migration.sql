-- Régua de cobrança (fatia 1): cada passo cobrado (ou pulado) de uma conta a receber. Tabela nova; nada existente muda.
CREATE TABLE "fin_cobrancas" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "titulo_id" TEXT NOT NULL,
    "passo" INTEGER NOT NULL,
    "canal" TEXT NOT NULL,
    "feito_por" TEXT,
    "feito_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_cobrancas_pkey" PRIMARY KEY ("id")
);

-- Duas pessoas no mesmo passo: o banco aceita uma só.
CREATE UNIQUE INDEX "fin_cobrancas_titulo_id_passo_key" ON "fin_cobrancas"("titulo_id", "passo");
CREATE INDEX "fin_cobrancas_entidade_id_idx" ON "fin_cobrancas"("entidade_id");

ALTER TABLE "fin_cobrancas" ADD CONSTRAINT "fin_cobrancas_titulo_id_fkey" FOREIGN KEY ("titulo_id") REFERENCES "fin_titulos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "fin_cobrancas"
  ADD CONSTRAINT "fin_cobrancas_passo_check" CHECK ("passo" IN (-3, 1, 7, 15)),
  ADD CONSTRAINT "fin_cobrancas_canal_check" CHECK ("canal" IN ('WHATSAPP','EMAIL','PULADO'));

ALTER TABLE "fin_cobrancas" ENABLE ROW LEVEL SECURITY;
