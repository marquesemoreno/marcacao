-- Reforma tributária (CBS/IBS), fase F1: tabelas oficiais da calculadora da Receita Federal
-- (github.com/ReceitaFederal/calculadora-rtc-regime-regular, licença MIT).
-- Iguais para todos os clientes (sem entidade_id). Carregadas por scripts/fin-fiscal-carga.ts,
-- que grava a versão da base. Ver ARQUITETURA_BPO_FINANCEIRO.md §5.8.

CREATE TABLE "fin_fiscal_versoes" (
    "versao" INTEGER NOT NULL,
    "codigo" TEXT NOT NULL,
    "publicada_em" DATE NOT NULL,
    "descricao" TEXT,
    "commit_origem" TEXT NOT NULL,
    "carregada_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fin_fiscal_versoes_pkey" PRIMARY KEY ("versao")
);

CREATE TABLE "fin_fiscal_nbs" (
    "codigo" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "item_lc116" TEXT,
    "inicio" DATE NOT NULL,
    "fim" DATE,
    CONSTRAINT "fin_fiscal_nbs_pkey" PRIMARY KEY ("codigo")
);

-- Um código pode ter mais de uma vigência (ex.: 000001 muda de CST em 2027).
CREATE TABLE "fin_fiscal_cclasstrib" (
    "codigo" CHAR(6) NOT NULL,
    "inicio" DATE NOT NULL,
    "fim" DATE,
    "cst" CHAR(3) NOT NULL,
    "descricao" TEXT NOT NULL,
    "tipo_aliquota" TEXT,
    "nomenclatura" TEXT,
    CONSTRAINT "fin_fiscal_cclasstrib_pkey" PRIMARY KEY ("codigo", "inicio")
);

CREATE TABLE "fin_fiscal_reducoes" (
    "cclasstrib" CHAR(6) NOT NULL,
    "cclasstrib_inicio" DATE NOT NULL,
    "tributo" TEXT NOT NULL,
    "percentual" DECIMAL(7,4) NOT NULL,
    "inicio" DATE NOT NULL,
    "fim" DATE,
    CONSTRAINT "fin_fiscal_reducoes_pkey" PRIMARY KEY ("cclasstrib", "cclasstrib_inicio", "tributo", "inicio"),
    CONSTRAINT "fin_fiscal_reducoes_cclasstrib_cclasstrib_inicio_fkey" FOREIGN KEY ("cclasstrib", "cclasstrib_inicio")
      REFERENCES "fin_fiscal_cclasstrib"("codigo", "inicio") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fin_fiscal_reducoes_tributo_check" CHECK ("tributo" IN ('CBS','IBS_UF','IBS_MUN','IS')),
    CONSTRAINT "fin_fiscal_reducoes_percentual_check" CHECK ("percentual" BETWEEN 0 AND 100)
);

-- NBS × item da lista do ISS (LC 116) × cClassTrib: o que a conferência de cadastro usa.
CREATE TABLE "fin_fiscal_nbs_classificacao" (
    "nbs" TEXT NOT NULL,
    "item_lc116" TEXT NOT NULL,
    "cclasstrib" CHAR(6) NOT NULL,
    "inicio" DATE NOT NULL,
    "fim" DATE,
    CONSTRAINT "fin_fiscal_nbs_classificacao_pkey" PRIMARY KEY ("nbs", "item_lc116", "cclasstrib", "inicio"),
    CONSTRAINT "fin_fiscal_nbs_classificacao_nbs_fkey" FOREIGN KEY ("nbs")
      REFERENCES "fin_fiscal_nbs"("codigo") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "fin_fiscal_nbs_classificacao_cclasstrib_idx" ON "fin_fiscal_nbs_classificacao"("cclasstrib");

CREATE TABLE "fin_fiscal_aliquotas_ref" (
    "tributo" TEXT NOT NULL,
    "ente" TEXT NOT NULL DEFAULT '',
    "aliquota" DECIMAL(7,4) NOT NULL,
    "inicio" DATE NOT NULL,
    "fim" DATE,
    CONSTRAINT "fin_fiscal_aliquotas_ref_pkey" PRIMARY KEY ("tributo", "ente", "inicio"),
    CONSTRAINT "fin_fiscal_aliquotas_ref_tributo_check" CHECK ("tributo" IN ('CBS','IBS_UF','IBS_MUN','IS'))
);

-- Mesma trava das outras tabelas: acesso só pelo servidor (RLS ligado, sem política).
ALTER TABLE "fin_fiscal_versoes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_fiscal_nbs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_fiscal_cclasstrib" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_fiscal_reducoes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_fiscal_nbs_classificacao" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_fiscal_aliquotas_ref" ENABLE ROW LEVEL SECURITY;
