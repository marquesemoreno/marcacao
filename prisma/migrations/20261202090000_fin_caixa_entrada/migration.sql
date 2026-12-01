-- CreateTable
CREATE TABLE "fin_documentos" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "canal" TEXT NOT NULL,
    "tipo" TEXT,
    "formato" TEXT NOT NULL,
    "nome_arquivo" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "tamanho_bytes" INTEGER NOT NULL,
    "storage_path" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "enviado_por_user_id" TEXT,
    "enviado_por_telefone" TEXT,
    "extraido" JSONB,
    "confianca_bp" INTEGER,
    "avisos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'RECEBIDO',
    "pendencia_texto" TEXT,
    "descartado_motivo" TEXT,
    "titulo_id" TEXT,
    "guarda_ate" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fin_documentos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fin_documentos_entidade_id_status_created_at_idx" ON "fin_documentos"("entidade_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "fin_documentos_titulo_id_idx" ON "fin_documentos"("titulo_id");

-- CreateIndex
CREATE UNIQUE INDEX "fin_documentos_entidade_id_sha256_key" ON "fin_documentos"("entidade_id", "sha256");

-- AddForeignKey
ALTER TABLE "fin_documentos" ADD CONSTRAINT "fin_documentos_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_documentos" ADD CONSTRAINT "fin_documentos_titulo_id_fkey" FOREIGN KEY ("titulo_id") REFERENCES "fin_titulos"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ── B3: travas do banco (escritas à mão) ─────────────────────────────────────
ALTER TABLE "fin_documentos"
  ADD CONSTRAINT "fin_documentos_canal_check" CHECK ("canal" IN ('WHATSAPP','PORTAL','UPLOAD','EMAIL','NIBO')),
  ADD CONSTRAINT "fin_documentos_tipo_check" CHECK ("tipo" IS NULL OR "tipo" IN ('BOLETO','NFSE','NFE','RECIBO','COMPROVANTE','FATURA_CARTAO','CONTRATO','OUTRO')),
  ADD CONSTRAINT "fin_documentos_formato_check" CHECK ("formato" IN ('IMAGEM','PDF','XML')),
  ADD CONSTRAINT "fin_documentos_status_check" CHECK ("status" IN ('RECEBIDO','LIDO','PENDENTE_INFO','CLASSIFICADO','DUPLICADO','DESCARTADO')),
  ADD CONSTRAINT "fin_documentos_confianca_check" CHECK ("confianca_bp" IS NULL OR "confianca_bp" BETWEEN 0 AND 10000),
  ADD CONSTRAINT "fin_documentos_tamanho_check" CHECK ("tamanho_bytes" > 0 AND "tamanho_bytes" <= 15728640),
  ADD CONSTRAINT "fin_documentos_sha_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
  -- O arquivo fica na pasta da própria empresa no bucket privado.
  ADD CONSTRAINT "fin_documentos_path_check" CHECK ("storage_path" LIKE 'fin/' || "entidade_id" || '/%' AND "storage_path" NOT LIKE '%..%'),
  ADD CONSTRAINT "fin_documentos_pendencia_check" CHECK ("status" <> 'PENDENTE_INFO' OR "pendencia_texto" IS NOT NULL),
  ADD CONSTRAINT "fin_documentos_descarte_check" CHECK ("status" <> 'DESCARTADO' OR "descartado_motivo" IS NOT NULL);

-- O título ligado ao documento é da mesma empresa.
CREATE OR REPLACE FUNCTION fin_documento_titulo_valido() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW.titulo_id IS NOT NULL AND (SELECT entidade_id FROM fin_titulos WHERE id = NEW.titulo_id) IS DISTINCT FROM NEW.entidade_id THEN
    RAISE EXCEPTION 'Título de outra empresa';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER fin_documentos_titulo_valido BEFORE INSERT OR UPDATE OF titulo_id, entidade_id ON fin_documentos
  FOR EACH ROW EXECUTE FUNCTION fin_documento_titulo_valido();

-- Sem policy: só o servidor (service role) lê e grava, como as outras tabelas fin_*.
ALTER TABLE "fin_documentos" ENABLE ROW LEVEL SECURITY;
