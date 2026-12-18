-- Chave Pix da empresa, para o copia e cola nas contas a receber.
-- Só acrescenta duas colunas opcionais; não mexe em dado existente.
ALTER TABLE "fin_entidades"
  ADD COLUMN "pix_chave" TEXT,
  ADD COLUMN "pix_nome" TEXT;

-- O código Pix corta o nome em 25 letras e a chave em 77. CPF (11 dígitos) não entra.
ALTER TABLE "fin_entidades"
  ADD CONSTRAINT "fin_entidades_pix_check" CHECK (
    ("pix_chave" IS NULL OR (char_length("pix_chave") <= 77 AND "pix_chave" !~ '^[0-9]{11}$'))
    AND ("pix_nome" IS NULL OR char_length("pix_nome") <= 25)
  );
