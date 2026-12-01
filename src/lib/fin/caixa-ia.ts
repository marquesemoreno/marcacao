import "server-only";
import type OpenAI from "openai";
import { aiChat, isAiConfigured } from "@/lib/ai-gateway";
import { errorSummary } from "@/lib/safe-error";
import { camposDaIa } from "./caixa-ia-parse";
import type { CamposIa } from "./caixa";

/** Leitura de foto ou PDF de conta pela IA (B3), pelo portão LGPD. A IA só completa: a linha
 * digitável que ela transcreve é conferida pelo algoritmo (boleto.ts) antes de valer. Uma
 * chamada, ferramenta forçada, temperatura 0. `null` sem IA ou em falha — nunca lança. */

const TOOL: OpenAI.Chat.Completions.ChatCompletionTool = {
  type: "function",
  function: {
    name: "dadosDaConta",
    description: "Dados de uma conta a pagar (boleto, nota fiscal, fatura ou recibo) lidos do documento.",
    parameters: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ["BOLETO", "NFSE", "NFE", "RECIBO", "FATURA_CARTAO", "COMPROVANTE", "CONTRATO", "OUTRO"] },
        linhaDigitavel: { type: "string", description: "Linha digitável do boleto ou código da conta de consumo, todos os dígitos exatamente como impressos. Omitir se não houver." },
        valor: { type: "string", description: "Valor a pagar (total do documento), como impresso, ex.: 1.234,56" },
        vencimento: { type: "string", description: "Data de vencimento, DD/MM/AAAA" },
        emissao: { type: "string", description: "Data de emissão, DD/MM/AAAA" },
        emissorNome: { type: "string", description: "Quem cobra (beneficiário, cedente ou prestador)" },
        emissorCnpj: { type: "string", description: "CNPJ de quem cobra" },
        numero: { type: "string", description: "Número do documento ou da nota" },
        descricao: { type: "string", description: "O que está sendo cobrado, em poucas palavras" },
      },
      required: ["tipo"],
    },
  },
};

export type LeituraIa = CamposIa & { tipo: string | null };

export async function lerContaComIa(arquivo: { buffer: Buffer; mime: string; nome: string; formato: "IMAGEM" | "PDF" }, clinicId: string | null, preservar: string[]): Promise<LeituraIa | null> {
  if (!isAiConfigured()) return null;
  const dataUrl = `data:${arquivo.mime};base64,${arquivo.buffer.toString("base64")}`;
  const parte =
    arquivo.formato === "PDF"
      ? ({ type: "file", file: { filename: arquivo.nome.slice(0, 80) || "documento.pdf", file_data: dataUrl } } as const)
      : ({ type: "image_url", image_url: { url: dataUrl } } as const);
  try {
    const completion = await aiChat(
      { feature: "financeiro-documento", clinicId, preserveTerms: preservar },
      {
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        messages: [
          {
            role: "system",
            content:
              "Você lê contas a pagar de uma empresa (boleto, nota fiscal, fatura, recibo). Use a ferramenta. Copie números exatamente como impressos. Nunca invente: omita o campo que não estiver legível.",
          },
          { role: "user", content: [{ type: "text", text: "Leia este documento." }, parte] as OpenAI.Chat.Completions.ChatCompletionContentPart[] },
        ],
        tools: [TOOL],
        tool_choice: { type: "function", function: { name: "dadosDaConta" } },
        max_tokens: 400,
        temperature: 0,
      },
    );
    const call = completion.choices[0]?.message?.tool_calls?.[0];
    if (!call || call.type !== "function") return null;
    const args = JSON.parse(call.function.arguments) as Record<string, unknown>;
    return { ...camposDaIa(args), tipo: typeof args.tipo === "string" ? args.tipo : null };
  } catch (e) {
    console.error("Falha ao ler documento do financeiro:", errorSummary(e));
    return null;
  }
}
