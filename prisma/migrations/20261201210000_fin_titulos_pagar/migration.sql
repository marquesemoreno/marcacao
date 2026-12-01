-- CreateTable
CREATE TABLE "fin_titulos" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "natureza" TEXT NOT NULL,
    "contraparte_id" TEXT,
    "descricao" TEXT NOT NULL,
    "documento_numero" TEXT,
    "data_emissao" DATE NOT NULL,
    "data_competencia" DATE NOT NULL,
    "apropriacao_meses" INTEGER NOT NULL DEFAULT 1,
    "valor_centavos" BIGINT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ABERTO',
    "etapa" TEXT NOT NULL DEFAULT 'RASCUNHO',
    "aprovado_por" TEXT,
    "aprovado_em" TIMESTAMP(3),
    "aprovacao_regra" TEXT,
    "rejeitado_motivo" TEXT,
    "cancelado_motivo" TEXT,
    "origem" TEXT NOT NULL DEFAULT 'CONECTA',
    "origem_id" TEXT,
    "versao" INTEGER NOT NULL DEFAULT 1,
    "criado_por" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fin_titulos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_titulo_rateios" (
    "id" TEXT NOT NULL,
    "titulo_id" TEXT NOT NULL,
    "conta_id" TEXT NOT NULL,
    "centro_custo_id" TEXT,
    "percentual_bp" INTEGER,
    "valor_centavos" BIGINT NOT NULL,
    "ordem" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "fin_titulo_rateios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_titulo_apropriacoes" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "rateio_id" TEXT NOT NULL,
    "competencia" DATE NOT NULL,
    "valor_centavos" BIGINT NOT NULL,
    "ajuste_de_meses_fechados" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "fin_titulo_apropriacoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_parcelas" (
    "id" TEXT NOT NULL,
    "titulo_id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "vencimento" DATE NOT NULL,
    "valor_centavos" BIGINT NOT NULL,
    "forma" TEXT,
    "linha_digitavel" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ABERTA',

    CONSTRAINT "fin_parcelas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_rateio_modelos" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "conta_id" TEXT,
    "linhas" JSONB NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fin_rateio_modelos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_eventos" (
    "id" BIGSERIAL NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "alvo" TEXT NOT NULL,
    "alvo_id" TEXT NOT NULL,
    "evento" TEXT NOT NULL,
    "de" TEXT,
    "para" TEXT,
    "papel" TEXT NOT NULL,
    "user_id" TEXT,
    "motivo" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_eventos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_alcadas" (
    "entidade_id" TEXT NOT NULL,
    "aprova_sozinho_ate_centavos" BIGINT NOT NULL DEFAULT 0,
    "so_contraparte_conhecida" BOOLEAN NOT NULL DEFAULT true,
    "exige_2fa_acima_centavos" BIGINT NOT NULL DEFAULT 1000000,
    "socio_aprova" BOOLEAN NOT NULL DEFAULT false,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fin_alcadas_pkey" PRIMARY KEY ("entidade_id")
);

-- CreateIndex
CREATE INDEX "fin_titulos_entidade_id_natureza_etapa_idx" ON "fin_titulos"("entidade_id", "natureza", "etapa");

-- CreateIndex
CREATE INDEX "fin_titulos_entidade_id_data_competencia_idx" ON "fin_titulos"("entidade_id", "data_competencia");

-- CreateIndex
CREATE UNIQUE INDEX "fin_titulos_entidade_id_origem_origem_id_key" ON "fin_titulos"("entidade_id", "origem", "origem_id");

-- CreateIndex
CREATE INDEX "fin_titulo_rateios_titulo_id_idx" ON "fin_titulo_rateios"("titulo_id");

-- CreateIndex
CREATE INDEX "fin_titulo_apropriacoes_entidade_id_competencia_idx" ON "fin_titulo_apropriacoes"("entidade_id", "competencia");

-- CreateIndex
CREATE UNIQUE INDEX "fin_titulo_apropriacoes_rateio_id_competencia_key" ON "fin_titulo_apropriacoes"("rateio_id", "competencia");

-- CreateIndex
CREATE INDEX "fin_parcelas_vencimento_idx" ON "fin_parcelas"("vencimento");

-- CreateIndex
CREATE UNIQUE INDEX "fin_parcelas_titulo_id_numero_key" ON "fin_parcelas"("titulo_id", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "fin_rateio_modelos_entidade_id_nome_key" ON "fin_rateio_modelos"("entidade_id", "nome");

-- CreateIndex
CREATE INDEX "fin_eventos_alvo_alvo_id_created_at_idx" ON "fin_eventos"("alvo", "alvo_id", "created_at");

-- AddForeignKey
ALTER TABLE "fin_titulos" ADD CONSTRAINT "fin_titulos_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_titulos" ADD CONSTRAINT "fin_titulos_contraparte_id_fkey" FOREIGN KEY ("contraparte_id") REFERENCES "fin_contrapartes"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_titulo_rateios" ADD CONSTRAINT "fin_titulo_rateios_titulo_id_fkey" FOREIGN KEY ("titulo_id") REFERENCES "fin_titulos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_titulo_rateios" ADD CONSTRAINT "fin_titulo_rateios_conta_id_fkey" FOREIGN KEY ("conta_id") REFERENCES "fin_plano_contas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_titulo_rateios" ADD CONSTRAINT "fin_titulo_rateios_centro_custo_id_fkey" FOREIGN KEY ("centro_custo_id") REFERENCES "fin_centros_custo"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_titulo_apropriacoes" ADD CONSTRAINT "fin_titulo_apropriacoes_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_titulo_apropriacoes" ADD CONSTRAINT "fin_titulo_apropriacoes_rateio_id_fkey" FOREIGN KEY ("rateio_id") REFERENCES "fin_titulo_rateios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_parcelas" ADD CONSTRAINT "fin_parcelas_titulo_id_fkey" FOREIGN KEY ("titulo_id") REFERENCES "fin_titulos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_rateio_modelos" ADD CONSTRAINT "fin_rateio_modelos_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_rateio_modelos" ADD CONSTRAINT "fin_rateio_modelos_conta_id_fkey" FOREIGN KEY ("conta_id") REFERENCES "fin_plano_contas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_eventos" ADD CONSTRAINT "fin_eventos_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_alcadas" ADD CONSTRAINT "fin_alcadas_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ─── Travas (B2, ARQUITETURA_BPO_FINANCEIRO.md §4.1–4.3 e §4.9 c/d) ───
ALTER TABLE "fin_titulos"
  ADD CONSTRAINT "fin_titulos_natureza_check" CHECK ("natureza" IN ('RECEBER','PAGAR')),
  ADD CONSTRAINT "fin_titulos_valor_check" CHECK ("valor_centavos" > 0),
  ADD CONSTRAINT "fin_titulos_meses_check" CHECK ("apropriacao_meses" BETWEEN 1 AND 60),
  ADD CONSTRAINT "fin_titulos_competencia_check" CHECK (extract(day FROM "data_competencia") = 1),
  ADD CONSTRAINT "fin_titulos_status_check" CHECK ("status" IN ('ABERTO','PARCIAL','QUITADO','CANCELADO')),
  ADD CONSTRAINT "fin_titulos_etapa_check" CHECK ("etapa" IN (
    'RASCUNHO','AGUARDANDO_APROVACAO','REJEITADO','APROVADO','AGENDADO','PAGO','CONCILIADO','CANCELADO',
    'PREVISTO','FATURADO','A_LIQUIDAR','RECEBIDO','GUIA_EMITIDA','LOTE_ENVIADO','PAGO_PARCIAL','GLOSADO','EM_RECURSO')),
  ADD CONSTRAINT "fin_titulos_regra_check" CHECK ("aprovacao_regra" IS NULL OR "aprovacao_regra" IN ('ALCADA','GESTOR','SOCIO_DELEGADO')),
  ADD CONSTRAINT "fin_titulos_origem_check" CHECK ("origem" IN ('CONECTA','NIBO','ERP','AGENDA','TISS','DOCUMENTO','RECORRENCIA','PACOTE','IMPOSTO')),
  ADD CONSTRAINT "fin_titulos_cancelado_check" CHECK (("etapa" = 'CANCELADO') = ("status" = 'CANCELADO'));

ALTER TABLE "fin_titulo_rateios"
  ADD CONSTRAINT "fin_titulo_rateios_bp_check" CHECK ("percentual_bp" IS NULL OR "percentual_bp" BETWEEN 1 AND 10000),
  ADD CONSTRAINT "fin_titulo_rateios_valor_check" CHECK ("valor_centavos" > 0);

ALTER TABLE "fin_titulo_apropriacoes"
  ADD CONSTRAINT "fin_titulo_apropriacoes_comp_check" CHECK (extract(day FROM "competencia") = 1),
  ADD CONSTRAINT "fin_titulo_apropriacoes_valor_check" CHECK ("valor_centavos" > 0);

ALTER TABLE "fin_parcelas"
  ADD CONSTRAINT "fin_parcelas_numero_check" CHECK ("numero" >= 1),
  ADD CONSTRAINT "fin_parcelas_valor_check" CHECK ("valor_centavos" > 0),
  ADD CONSTRAINT "fin_parcelas_status_check" CHECK ("status" IN ('ABERTA','PARCIAL','QUITADA','CANCELADA')),
  ADD CONSTRAINT "fin_parcelas_forma_check" CHECK ("forma" IS NULL OR "forma" IN ('PIX','BOLETO','CARTAO_CREDITO','CARTAO_DEBITO','DINHEIRO','TRANSFERENCIA','CONVENIO','DEBITO_AUTOMATICO'));
-- Boleto lançado duas vezes.
CREATE UNIQUE INDEX "fin_parcelas_linha_digitavel_key" ON "fin_parcelas" ("linha_digitavel") WHERE "linha_digitavel" IS NOT NULL;

ALTER TABLE "fin_eventos"
  ADD CONSTRAINT "fin_eventos_alvo_check" CHECK ("alvo" IN ('TITULO','DOCUMENTO','CONCILIACAO','FECHAMENTO','TABELA_PRECO'));

ALTER TABLE "fin_alcadas"
  ADD CONSTRAINT "fin_alcadas_valores_check" CHECK ("aprova_sozinho_ate_centavos" >= 0 AND "exige_2fa_acima_centavos" >= 0);

-- Linha do rateio: conta que aceita lançamento, do plano modelo ou da própria empresa; centro da
-- mesma empresa do título.
CREATE OR REPLACE FUNCTION fin_rateio_valido() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ent text;
BEGIN
  SELECT entidade_id INTO ent FROM fin_titulos WHERE id = NEW.titulo_id;
  IF NOT EXISTS (SELECT 1 FROM fin_plano_contas WHERE id = NEW.conta_id AND aceita_lancamento AND (entidade_id IS NULL OR entidade_id = ent)) THEN
    RAISE EXCEPTION 'Conta do rateio inválida (sintética ou de outra empresa)';
  END IF;
  IF NEW.centro_custo_id IS NOT NULL AND (SELECT entidade_id FROM fin_centros_custo WHERE id = NEW.centro_custo_id) IS DISTINCT FROM ent THEN
    RAISE EXCEPTION 'Centro de custo de outra empresa';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fin_titulo_rateios_valido BEFORE INSERT OR UPDATE ON fin_titulo_rateios
  FOR EACH ROW EXECUTE FUNCTION fin_rateio_valido();

-- O rateio fecha o valor do título e a competência fecha cada linha do rateio, no centavo.
-- Conferido no fim da transação (o título, o rateio e os meses são gravados juntos).
CREATE OR REPLACE FUNCTION fin_titulo_fecha() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE tid text; t record; soma bigint; r record;
BEGIN
  IF TG_TABLE_NAME = 'fin_titulos' THEN
    tid := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
  ELSIF TG_TABLE_NAME = 'fin_titulo_rateios' THEN
    tid := CASE WHEN TG_OP = 'DELETE' THEN OLD.titulo_id ELSE NEW.titulo_id END;
  ELSE
    tid := (SELECT titulo_id FROM fin_titulo_rateios WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.rateio_id ELSE NEW.rateio_id END);
  END IF;
  IF tid IS NULL THEN RETURN NULL; END IF;
  SELECT id, entidade_id, valor_centavos INTO t FROM fin_titulos WHERE id = tid;
  IF NOT FOUND THEN RETURN NULL; END IF;   -- título apagado (cascata)
  SELECT COALESCE(sum(valor_centavos), 0) INTO soma FROM fin_titulo_rateios WHERE titulo_id = tid;
  IF soma <> t.valor_centavos THEN
    RAISE EXCEPTION 'O rateio (% centavos) não fecha o valor do título (% centavos)', soma, t.valor_centavos;
  END IF;
  FOR r IN SELECT ra.id, ra.valor_centavos, COALESCE(sum(a.valor_centavos), 0) AS meses,
                  COALESCE(bool_or(a.entidade_id IS DISTINCT FROM t.entidade_id), false) AS outra
           FROM fin_titulo_rateios ra LEFT JOIN fin_titulo_apropriacoes a ON a.rateio_id = ra.id
           WHERE ra.titulo_id = tid GROUP BY ra.id, ra.valor_centavos LOOP
    IF r.meses <> r.valor_centavos THEN
      RAISE EXCEPTION 'A competência (% centavos) não fecha a linha do rateio (% centavos)', r.meses, r.valor_centavos;
    END IF;
    IF r.outra THEN RAISE EXCEPTION 'Competência gravada em outra empresa'; END IF;
  END LOOP;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER fin_titulos_fecha AFTER INSERT OR UPDATE OF valor_centavos ON fin_titulos
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fin_titulo_fecha();
CREATE CONSTRAINT TRIGGER fin_titulo_rateios_fecha AFTER INSERT OR UPDATE OR DELETE ON fin_titulo_rateios
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fin_titulo_fecha();
CREATE CONSTRAINT TRIGGER fin_titulo_apropriacoes_fecha AFTER INSERT OR UPDATE OR DELETE ON fin_titulo_apropriacoes
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fin_titulo_fecha();

-- Histórico não se reescreve.
CREATE OR REPLACE FUNCTION fin_evento_imutavel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'O histórico do financeiro não pode ser alterado'; END $$;
CREATE TRIGGER fin_eventos_imutavel BEFORE UPDATE ON fin_eventos FOR EACH ROW EXECUTE FUNCTION fin_evento_imutavel();

-- Mesma trava das outras tabelas: acesso só pelo servidor (RLS ligado, sem política).
ALTER TABLE "fin_titulos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_titulo_rateios" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_titulo_apropriacoes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_parcelas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_rateio_modelos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_eventos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_alcadas" ENABLE ROW LEVEL SECURITY;
