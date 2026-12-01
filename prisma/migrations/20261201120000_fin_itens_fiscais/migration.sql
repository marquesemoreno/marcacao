-- Reforma tributária, fase F2: ficha fiscal de cada serviço/produto da entidade (NBS, item da
-- lista do ISS, cClassTrib), conferida uma vez por quem atende o cliente e usada em toda nota.
-- Os códigos são conferidos contra fin_fiscal_* (F1) na action, na data da conferência.
-- Ver ARQUITETURA_BPO_FINANCEIRO.md §5.8.

CREATE TABLE "fin_itens_fiscais" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL DEFAULT 'SERVICO',
    "nome" TEXT NOT NULL,
    "clinic_procedure_id" TEXT,
    "tuss" TEXT,
    "nbs" TEXT,
    "ncm" TEXT,
    "item_lc116" TEXT,
    "cclasstrib" CHAR(6),
    "sugerido_por" TEXT,
    "conferido_por_user_id" TEXT,
    "conferido_em" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fin_itens_fiscais_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fin_itens_fiscais_entidade_id_nome_key" ON "fin_itens_fiscais"("entidade_id", "nome");
CREATE UNIQUE INDEX "fin_itens_fiscais_entidade_id_clinic_procedure_id_key" ON "fin_itens_fiscais"("entidade_id", "clinic_procedure_id");

ALTER TABLE "fin_itens_fiscais" ADD CONSTRAINT "fin_itens_fiscais_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fin_itens_fiscais" ADD CONSTRAINT "fin_itens_fiscais_clinic_procedure_id_fkey" FOREIGN KEY ("clinic_procedure_id") REFERENCES "clinic_procedures"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "fin_itens_fiscais" ADD CONSTRAINT "fin_itens_fiscais_tipo_check" CHECK ("tipo" IN ('SERVICO','PRODUTO'));
ALTER TABLE "fin_itens_fiscais" ADD CONSTRAINT "fin_itens_fiscais_sugerido_por_check" CHECK ("sugerido_por" IS NULL OR "sugerido_por" IN ('TABELA','IA','ANALISTA','ERP'));

-- Mesma trava das outras tabelas: acesso só pelo servidor (RLS ligado, sem política).
ALTER TABLE "fin_itens_fiscais" ENABLE ROW LEVEL SECURITY;
