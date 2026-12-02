-- CreateTable
CREATE TABLE "fin_movimentos" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "conta_bancaria_id" TEXT NOT NULL,
    "data_caixa" DATE NOT NULL,
    "tipo" TEXT NOT NULL,
    "valor_centavos" BIGINT NOT NULL,
    "parcela_id" TEXT,
    "principal_centavos" BIGINT,
    "juros_centavos" BIGINT NOT NULL DEFAULT 0,
    "multa_centavos" BIGINT NOT NULL DEFAULT 0,
    "desconto_centavos" BIGINT NOT NULL DEFAULT 0,
    "taxa_centavos" BIGINT NOT NULL DEFAULT 0,
    "transferencia_par_id" TEXT,
    "estorno_de_id" TEXT,
    "comprovante_documento_id" TEXT,
    "descricao" TEXT,
    "origem" TEXT NOT NULL DEFAULT 'CONECTA',
    "origem_id" TEXT,
    "criado_por" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_movimentos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_extrato_importacoes" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "conta_bancaria_id" TEXT NOT NULL,
    "formato" TEXT NOT NULL,
    "arquivo_nome" TEXT,
    "arquivo_sha256" TEXT NOT NULL,
    "periodo_inicio" DATE,
    "periodo_fim" DATE,
    "saldo_final_banco_centavos" BIGINT,
    "saldo_data" DATE,
    "linhas_novas" INTEGER NOT NULL DEFAULT 0,
    "importado_por" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_extrato_importacoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_extrato_linhas" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "importacao_id" TEXT NOT NULL,
    "conta_bancaria_id" TEXT NOT NULL,
    "fitid" TEXT NOT NULL,
    "data" DATE NOT NULL,
    "valor_centavos" BIGINT NOT NULL,
    "descricao" TEXT,
    "documento" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDENTE',
    "ignorada_motivo" TEXT,
    "regra_id" TEXT,

    CONSTRAINT "fin_extrato_linhas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_conciliacoes" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "grupo_id" TEXT NOT NULL,
    "extrato_linha_id" TEXT NOT NULL,
    "movimento_id" TEXT NOT NULL,
    "regra" TEXT NOT NULL,
    "confianca_bp" INTEGER,
    "preparado_por" TEXT,
    "revisado_por" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "desfeita_em" TIMESTAMP(3),
    "desfeita_por" TEXT,

    CONSTRAINT "fin_conciliacoes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fin_movimentos_estorno_de_id_key" ON "fin_movimentos"("estorno_de_id");

-- CreateIndex
CREATE INDEX "fin_movimentos_conta_bancaria_id_data_caixa_idx" ON "fin_movimentos"("conta_bancaria_id", "data_caixa");

-- CreateIndex
CREATE INDEX "fin_movimentos_parcela_id_idx" ON "fin_movimentos"("parcela_id");

-- CreateIndex
CREATE UNIQUE INDEX "fin_movimentos_entidade_id_origem_origem_id_key" ON "fin_movimentos"("entidade_id", "origem", "origem_id");

-- CreateIndex
CREATE UNIQUE INDEX "fin_extrato_importacoes_conta_bancaria_id_arquivo_sha256_key" ON "fin_extrato_importacoes"("conta_bancaria_id", "arquivo_sha256");

-- CreateIndex
CREATE INDEX "fin_extrato_linhas_conta_bancaria_id_status_data_idx" ON "fin_extrato_linhas"("conta_bancaria_id", "status", "data");

-- CreateIndex
CREATE UNIQUE INDEX "fin_extrato_linhas_conta_bancaria_id_fitid_key" ON "fin_extrato_linhas"("conta_bancaria_id", "fitid");

-- CreateIndex
CREATE INDEX "fin_conciliacoes_grupo_id_idx" ON "fin_conciliacoes"("grupo_id");

-- CreateIndex
CREATE INDEX "fin_conciliacoes_extrato_linha_id_idx" ON "fin_conciliacoes"("extrato_linha_id");

-- CreateIndex
CREATE INDEX "fin_conciliacoes_movimento_id_idx" ON "fin_conciliacoes"("movimento_id");

-- AddForeignKey
ALTER TABLE "fin_movimentos" ADD CONSTRAINT "fin_movimentos_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_movimentos" ADD CONSTRAINT "fin_movimentos_conta_bancaria_id_fkey" FOREIGN KEY ("conta_bancaria_id") REFERENCES "fin_contas_bancarias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_movimentos" ADD CONSTRAINT "fin_movimentos_parcela_id_fkey" FOREIGN KEY ("parcela_id") REFERENCES "fin_parcelas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_movimentos" ADD CONSTRAINT "fin_movimentos_estorno_de_id_fkey" FOREIGN KEY ("estorno_de_id") REFERENCES "fin_movimentos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_movimentos" ADD CONSTRAINT "fin_movimentos_comprovante_documento_id_fkey" FOREIGN KEY ("comprovante_documento_id") REFERENCES "fin_documentos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_extrato_importacoes" ADD CONSTRAINT "fin_extrato_importacoes_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_extrato_importacoes" ADD CONSTRAINT "fin_extrato_importacoes_conta_bancaria_id_fkey" FOREIGN KEY ("conta_bancaria_id") REFERENCES "fin_contas_bancarias"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_extrato_linhas" ADD CONSTRAINT "fin_extrato_linhas_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_extrato_linhas" ADD CONSTRAINT "fin_extrato_linhas_importacao_id_fkey" FOREIGN KEY ("importacao_id") REFERENCES "fin_extrato_importacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_extrato_linhas" ADD CONSTRAINT "fin_extrato_linhas_conta_bancaria_id_fkey" FOREIGN KEY ("conta_bancaria_id") REFERENCES "fin_contas_bancarias"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_conciliacoes" ADD CONSTRAINT "fin_conciliacoes_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_conciliacoes" ADD CONSTRAINT "fin_conciliacoes_extrato_linha_id_fkey" FOREIGN KEY ("extrato_linha_id") REFERENCES "fin_extrato_linhas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_conciliacoes" ADD CONSTRAINT "fin_conciliacoes_movimento_id_fkey" FOREIGN KEY ("movimento_id") REFERENCES "fin_movimentos"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- ── B4: travas do banco (escritas à mão) ─────────────────────────────────────
ALTER TABLE "fin_movimentos"
  ADD CONSTRAINT "fin_movimentos_tipo_check" CHECK ("tipo" IN ('BAIXA','TRANSFERENCIA','TARIFA','ANTECIPACAO','AJUSTE','ESTORNO','ADIANTAMENTO')),
  ADD CONSTRAINT "fin_movimentos_valor_check" CHECK ("valor_centavos" <> 0),
  ADD CONSTRAINT "fin_movimentos_origem_check" CHECK ("origem" IN ('CONECTA','EXTRATO','NIBO','ERP')),
  ADD CONSTRAINT "fin_movimentos_acessorios_check" CHECK ("juros_centavos" >= 0 AND "multa_centavos" >= 0 AND "desconto_centavos" >= 0 AND "taxa_centavos" >= 0),
  -- Baixa abate parcela; estorno aponta o original; os outros tipos não têm parcela.
  ADD CONSTRAINT "fin_movimentos_baixa_check" CHECK ("tipo" <> 'BAIXA' OR ("parcela_id" IS NOT NULL AND COALESCE("principal_centavos", 0) > 0)),
  ADD CONSTRAINT "fin_movimentos_estorno_check" CHECK (("tipo" = 'ESTORNO') = ("estorno_de_id" IS NOT NULL)),
  ADD CONSTRAINT "fin_movimentos_parcela_check" CHECK ("parcela_id" IS NULL OR "tipo" IN ('BAIXA','ESTORNO'));

ALTER TABLE "fin_extrato_importacoes"
  ADD CONSTRAINT "fin_extrato_importacoes_formato_check" CHECK ("formato" IN ('OFX','CSV','PDF','NIBO','API')),
  ADD CONSTRAINT "fin_extrato_importacoes_sha_check" CHECK ("arquivo_sha256" ~ '^[0-9a-f]{64}$');

ALTER TABLE "fin_extrato_linhas"
  ADD CONSTRAINT "fin_extrato_linhas_status_check" CHECK ("status" IN ('PENDENTE','SUGERIDA','CONCILIADA','IGNORADA')),
  ADD CONSTRAINT "fin_extrato_linhas_ignorada_check" CHECK ("status" <> 'IGNORADA' OR "ignorada_motivo" IS NOT NULL);

ALTER TABLE "fin_conciliacoes"
  ADD CONSTRAINT "fin_conciliacoes_regra_check" CHECK ("regra" IN ('REFERENCIA','VALOR_DATA','TRANSPOSICAO','AGRUPAMENTO','REGRA','MANUAL','IA')),
  ADD CONSTRAINT "fin_conciliacoes_confianca_check" CHECK ("confianca_bp" IS NULL OR "confianca_bp" BETWEEN 0 AND 10000),
  ADD CONSTRAINT "fin_conciliacoes_revisor_check" CHECK ("revisado_por" IS NULL OR "revisado_por" <> "preparado_por");

-- Uma conciliação ativa por linha e por movimento.
CREATE UNIQUE INDEX "fin_conciliacoes_linha_ativa_key" ON "fin_conciliacoes" ("extrato_linha_id") WHERE "desfeita_em" IS NULL;
CREATE UNIQUE INDEX "fin_conciliacoes_movimento_ativo_key" ON "fin_conciliacoes" ("movimento_id") WHERE "desfeita_em" IS NULL;

-- Tudo da mesma empresa (e a conciliação, da mesma conta bancária).
CREATE OR REPLACE FUNCTION fin_movimento_valido() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF (SELECT entidade_id FROM fin_contas_bancarias WHERE id = NEW.conta_bancaria_id) IS DISTINCT FROM NEW.entidade_id THEN
    RAISE EXCEPTION 'Conta bancária de outra empresa';
  END IF;
  IF NEW.parcela_id IS NOT NULL AND (SELECT t.entidade_id FROM fin_parcelas p JOIN fin_titulos t ON t.id = p.titulo_id WHERE p.id = NEW.parcela_id) IS DISTINCT FROM NEW.entidade_id THEN
    RAISE EXCEPTION 'Parcela de outra empresa';
  END IF;
  IF NEW.estorno_de_id IS NOT NULL AND (SELECT entidade_id FROM fin_movimentos WHERE id = NEW.estorno_de_id) IS DISTINCT FROM NEW.entidade_id THEN
    RAISE EXCEPTION 'Estorno de movimento de outra empresa';
  END IF;
  IF NEW.comprovante_documento_id IS NOT NULL AND (SELECT entidade_id FROM fin_documentos WHERE id = NEW.comprovante_documento_id) IS DISTINCT FROM NEW.entidade_id THEN
    RAISE EXCEPTION 'Comprovante de outra empresa';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER fin_movimentos_valido BEFORE INSERT OR UPDATE OF comprovante_documento_id ON fin_movimentos FOR EACH ROW EXECUTE FUNCTION fin_movimento_valido();

-- Movimento só acrescenta: corrige-se com estorno. Só o comprovante pode ser anexado depois.
CREATE OR REPLACE FUNCTION fin_movimento_imutavel() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF (to_jsonb(NEW) - 'comprovante_documento_id') IS DISTINCT FROM (to_jsonb(OLD) - 'comprovante_documento_id') THEN
    RAISE EXCEPTION 'Movimento de caixa não se altera: faça o estorno';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER fin_movimentos_imutavel BEFORE UPDATE ON fin_movimentos FOR EACH ROW EXECUTE FUNCTION fin_movimento_imutavel();

CREATE OR REPLACE FUNCTION fin_extrato_valido() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF (SELECT entidade_id FROM fin_contas_bancarias WHERE id = NEW.conta_bancaria_id) IS DISTINCT FROM NEW.entidade_id THEN
    RAISE EXCEPTION 'Conta bancária de outra empresa';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER fin_extrato_importacoes_valido BEFORE INSERT OR UPDATE OF conta_bancaria_id, entidade_id ON fin_extrato_importacoes FOR EACH ROW EXECUTE FUNCTION fin_extrato_valido();
CREATE TRIGGER fin_extrato_linhas_valido BEFORE INSERT OR UPDATE OF conta_bancaria_id, entidade_id ON fin_extrato_linhas FOR EACH ROW EXECUTE FUNCTION fin_extrato_valido();

CREATE OR REPLACE FUNCTION fin_conciliacao_valida() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE l record; m record;
BEGIN
  SELECT entidade_id, conta_bancaria_id, valor_centavos INTO l FROM fin_extrato_linhas WHERE id = NEW.extrato_linha_id;
  SELECT entidade_id, conta_bancaria_id INTO m FROM fin_movimentos WHERE id = NEW.movimento_id;
  IF l.entidade_id IS DISTINCT FROM NEW.entidade_id OR m.entidade_id IS DISTINCT FROM NEW.entidade_id THEN
    RAISE EXCEPTION 'Conciliação entre empresas diferentes';
  END IF;
  IF l.conta_bancaria_id IS DISTINCT FROM m.conta_bancaria_id THEN
    RAISE EXCEPTION 'Linha do extrato e movimento de contas bancárias diferentes';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER fin_conciliacoes_valida BEFORE INSERT ON fin_conciliacoes FOR EACH ROW EXECUTE FUNCTION fin_conciliacao_valida();

-- Sem policy: só o servidor (service role) lê e grava, como as outras tabelas fin_*.
ALTER TABLE "fin_movimentos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_extrato_importacoes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_extrato_linhas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_conciliacoes" ENABLE ROW LEVEL SECURITY;
