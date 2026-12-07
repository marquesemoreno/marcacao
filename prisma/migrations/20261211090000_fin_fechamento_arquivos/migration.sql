-- Pasta do mês (3c): provas do fechamento por competência. Tabela nova, nada existente muda.
CREATE TABLE "fin_fechamento_arquivos" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "competencia" TEXT NOT NULL,
    "nome_arquivo" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "tamanho_bytes" INTEGER NOT NULL,
    "storage_path" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "enviado_por_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_fechamento_arquivos_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fin_fechamento_arquivos_entidade_id_competencia_sha256_key" ON "fin_fechamento_arquivos"("entidade_id", "competencia", "sha256");

ALTER TABLE "fin_fechamento_arquivos" ADD CONSTRAINT "fin_fechamento_arquivos_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "fin_fechamento_arquivos"
  ADD CONSTRAINT "fin_fechamento_arquivos_competencia_check" CHECK ("competencia" ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  ADD CONSTRAINT "fin_fechamento_arquivos_tamanho_check" CHECK ("tamanho_bytes" > 0 AND "tamanho_bytes" <= 15728640),
  ADD CONSTRAINT "fin_fechamento_arquivos_sha_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "fin_fechamento_arquivos_path_check" CHECK ("storage_path" LIKE 'fin/' || "entidade_id" || '/%' AND "storage_path" NOT LIKE '%..%');

ALTER TABLE "fin_fechamento_arquivos" ENABLE ROW LEVEL SECURITY;
