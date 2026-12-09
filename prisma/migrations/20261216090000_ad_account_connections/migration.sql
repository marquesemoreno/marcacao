-- Contas de anúncio por clínica (Meta Ads / Google Ads) e histórico de sincronização.

-- CreateTable
CREATE TABLE "ad_account_connections" (
    "id" TEXT NOT NULL,
    "clinic_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "account_id" TEXT NOT NULL DEFAULT '',
    "account_name" TEXT,
    "currency" TEXT,
    "pixel_id" TEXT,
    "login_customer_id" TEXT,
    "conversion_action_scheduled" TEXT,
    "conversion_action_attended" TEXT,
    "access_token" TEXT,
    "refresh_token" TEXT,
    "token_hint" TEXT,
    "only_with_consent" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "last_error" TEXT,
    "metrics" JSONB,
    "last_sync_at" TIMESTAMP(3),
    "connected_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_account_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_sync_logs" (
    "id" TEXT NOT NULL,
    "clinic_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "detail" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_sync_logs_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "ad_conversions" ADD COLUMN "google_sent_at" TIMESTAMP(3),
ADD COLUMN "google_error" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "ad_account_connections_clinic_id_provider_key" ON "ad_account_connections"("clinic_id", "provider");

-- CreateIndex
CREATE INDEX "ad_sync_logs_clinic_id_created_at_idx" ON "ad_sync_logs"("clinic_id", "created_at");

-- AddForeignKey
ALTER TABLE "ad_account_connections" ADD CONSTRAINT "ad_account_connections_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_sync_logs" ADD CONSTRAINT "ad_sync_logs_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (trava de segurança: o app conecta como dono do banco e não é afetado)
ALTER TABLE "ad_account_connections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ad_sync_logs" ENABLE ROW LEVEL SECURITY;
