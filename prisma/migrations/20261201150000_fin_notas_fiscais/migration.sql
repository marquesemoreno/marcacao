-- Reforma tributária, fase F3: notas lidas do XML (NFS-e nacional enviada pela gestão ou pelo
-- BPO; depois ADN e ERP), o item de cada nota e os achados das conferências fiscais.
-- Tomador pessoa física fica só como 'PF': CPF e nome do paciente não são guardados, nem o XML.
-- Ver ARQUITETURA_BPO_FINANCEIRO.md §5.8.

-- CreateTable
CREATE TABLE "fin_notas_fiscais" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "direcao" TEXT NOT NULL DEFAULT 'EMITIDA',
    "modelo" TEXT NOT NULL,
    "origem" TEXT NOT NULL DEFAULT 'UPLOAD',
    "chave" TEXT NOT NULL,
    "numero" TEXT,
    "emissao" DATE NOT NULL,
    "competencia" DATE,
    "tomador_tipo" TEXT,
    "tomador_documento" TEXT,
    "tomador_nome" TEXT,
    "valor_total_centavos" BIGINT NOT NULL,
    "iss_centavos" BIGINT NOT NULL DEFAULT 0,
    "iss_retido" BOOLEAN NOT NULL DEFAULT false,
    "cbs_centavos" BIGINT NOT NULL DEFAULT 0,
    "ibs_uf_centavos" BIGINT NOT NULL DEFAULT 0,
    "ibs_mun_centavos" BIGINT NOT NULL DEFAULT 0,
    "tem_grupo_ibscbs" BOOLEAN NOT NULL,
    "situacao" TEXT NOT NULL DEFAULT 'NORMAL',
    "importada_por_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fin_notas_fiscais_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_nota_itens" (
    "id" TEXT NOT NULL,
    "nota_id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "item_fiscal_id" TEXT,
    "descricao" TEXT,
    "nbs" TEXT,
    "ncm" TEXT,
    "item_lc116" TEXT,
    "cst" CHAR(3),
    "cclasstrib" CHAR(6),
    "base_centavos" BIGINT NOT NULL,
    "aliquota_cbs_bp" INTEGER,
    "aliquota_ibs_uf_bp" INTEGER,
    "aliquota_ibs_mun_bp" INTEGER,
    "reducao_cbs_bp" INTEGER,
    "reducao_ibs_uf_bp" INTEGER,
    "reducao_ibs_mun_bp" INTEGER,
    "cbs_centavos" BIGINT NOT NULL DEFAULT 0,
    "ibs_uf_centavos" BIGINT NOT NULL DEFAULT 0,
    "ibs_mun_centavos" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "fin_nota_itens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_fiscal_achados" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "regra" TEXT NOT NULL,
    "nivel" TEXT NOT NULL,
    "competencia" CHAR(7),
    "item_fiscal_id" TEXT,
    "nota_id" TEXT,
    "texto" TEXT NOT NULL,
    "impacto_centavos" BIGINT,
    "premissas" JSONB NOT NULL DEFAULT '{}',
    "base_fiscal_versao" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'ABERTO',
    "resolvido_por_user_id" TEXT,
    "resolvido_em" TIMESTAMP(3),
    "nota_resolucao" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_fiscal_achados_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fin_notas_fiscais_entidade_id_emissao_idx" ON "fin_notas_fiscais"("entidade_id", "emissao");

-- CreateIndex
CREATE UNIQUE INDEX "fin_notas_fiscais_entidade_id_chave_key" ON "fin_notas_fiscais"("entidade_id", "chave");

-- CreateIndex
CREATE UNIQUE INDEX "fin_nota_itens_nota_id_numero_key" ON "fin_nota_itens"("nota_id", "numero");

-- CreateIndex
CREATE INDEX "fin_fiscal_achados_entidade_id_status_tipo_idx" ON "fin_fiscal_achados"("entidade_id", "status", "tipo");

-- CreateIndex
CREATE INDEX "fin_fiscal_achados_nota_id_idx" ON "fin_fiscal_achados"("nota_id");

-- AddForeignKey
ALTER TABLE "fin_notas_fiscais" ADD CONSTRAINT "fin_notas_fiscais_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_nota_itens" ADD CONSTRAINT "fin_nota_itens_nota_id_fkey" FOREIGN KEY ("nota_id") REFERENCES "fin_notas_fiscais"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_nota_itens" ADD CONSTRAINT "fin_nota_itens_item_fiscal_id_fkey" FOREIGN KEY ("item_fiscal_id") REFERENCES "fin_itens_fiscais"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_fiscal_achados" ADD CONSTRAINT "fin_fiscal_achados_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_fiscal_achados" ADD CONSTRAINT "fin_fiscal_achados_item_fiscal_id_fkey" FOREIGN KEY ("item_fiscal_id") REFERENCES "fin_itens_fiscais"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_fiscal_achados" ADD CONSTRAINT "fin_fiscal_achados_nota_id_fkey" FOREIGN KEY ("nota_id") REFERENCES "fin_notas_fiscais"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "fin_notas_fiscais" ADD CONSTRAINT "fin_notas_fiscais_direcao_check" CHECK ("direcao" IN ('EMITIDA','RECEBIDA'));
ALTER TABLE "fin_notas_fiscais" ADD CONSTRAINT "fin_notas_fiscais_modelo_check" CHECK ("modelo" IN ('NFSE','NFE','NFCE'));
ALTER TABLE "fin_notas_fiscais" ADD CONSTRAINT "fin_notas_fiscais_origem_check" CHECK ("origem" IN ('UPLOAD','ADN','ERP'));
ALTER TABLE "fin_notas_fiscais" ADD CONSTRAINT "fin_notas_fiscais_tomador_tipo_check" CHECK ("tomador_tipo" IS NULL OR "tomador_tipo" IN ('PF','PJ','EXTERIOR'));
ALTER TABLE "fin_notas_fiscais" ADD CONSTRAINT "fin_notas_fiscais_situacao_check" CHECK ("situacao" IN ('NORMAL','CANCELADA','SUBSTITUIDA'));
ALTER TABLE "fin_fiscal_achados" ADD CONSTRAINT "fin_fiscal_achados_tipo_check" CHECK ("tipo" IN ('CADASTRO','NOTA','APURACAO','OPORTUNIDADE'));
ALTER TABLE "fin_fiscal_achados" ADD CONSTRAINT "fin_fiscal_achados_nivel_check" CHECK ("nivel" IN ('ERRO','RISCO','ALERTA','OPORTUNIDADE'));
ALTER TABLE "fin_fiscal_achados" ADD CONSTRAINT "fin_fiscal_achados_status_check" CHECK ("status" IN ('ABERTO','COM_CONTADOR','RESOLVIDO','DESCARTADO'));

-- Mesma trava das outras tabelas: acesso só pelo servidor (RLS ligado, sem política).
ALTER TABLE "fin_notas_fiscais" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_nota_itens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_fiscal_achados" ENABLE ROW LEVEL SECURITY;
