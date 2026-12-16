import "server-only";
import { createClient } from "@supabase/supabase-js";
import { configuracaoSupabase } from "./config";
import type { Cotacao, ForaDaTabela } from "../../domain/cotacao";

type Resultado = (Cotacao | ForaDaTabela) & {
  pedido: string;
  _versao_catalogo: string;
  nome_categoria: string | null;
  _origem: {
    cliente_id: string; veiculo_id: string; cliente: string;
    vendedor: string; whatsapp: string | null; base: string;
  };
};

// O cliente privilegiado não é exportado, não compartilha cookies e só chama esta RPC.
export async function gravarCotacao(negociacao: string, vendedor: string, resultado: Resultado) {
  const chave = process.env.SUPABASE_SECRET_KEY;
  if (!chave?.startsWith("sb_secret_")) return { erro: "Emissão indisponível. Confira a configuração do servidor." };
  const db = createClient(configuracaoSupabase().url, chave, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await db.rpc("emitir_cotacao", {
    p_negociacao_id: negociacao, p_vendedor_id: vendedor, p_resultado: resultado,
  }).single<{ cotacao_id: string }>();
  if (error?.code === "P3003") return { erro: "Catálogo alterado ou em atualização. Recalcule e confira os valores antes de emitir." };
  if (error && ["40001", "40P01", "55P03"].includes(error.code)) {
    return { erro: "Emissão cancelada por uma operação simultânea. Recalcule e confira os valores antes de emitir." };
  }
  if (error?.code === "P3001" || error?.code === "P3002") return { erro: "Os dados mudaram durante a emissão. Recalcule e confira antes de emitir." };
  if (error?.code === "23505") return { erro: "Possível emissão repetida. Consulte o histórico antes de continuar." };
  if (error || !data?.cotacao_id) return { erro: "Emissão não confirmada. Confira o histórico antes de tentar novamente." };
  return { id: data.cotacao_id };
}
