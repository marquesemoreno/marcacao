-- Meta por conta do plano (Fatia 4f). Tabela nova; nada existente muda.
CREATE TABLE "fin_metas_contas" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "mes" TEXT NOT NULL,
    "conta_codigo" TEXT NOT NULL,
    "valor_centavos" BIGINT NOT NULL,
    "atualizado_por" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fin_metas_contas_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fin_metas_contas_entidade_id_mes_conta_codigo_key" ON "fin_metas_contas"("entidade_id", "mes", "conta_codigo");

ALTER TABLE "fin_metas_contas" ADD CONSTRAINT "fin_metas_contas_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "fin_metas_contas" ADD CONSTRAINT "fin_metas_contas_valor_check" CHECK ("valor_centavos" >= 0);

ALTER TABLE "fin_metas_contas" ENABLE ROW LEVEL SECURITY;
