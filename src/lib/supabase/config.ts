export function configuracaoSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !chave?.startsWith("sb_publishable_")) {
    throw new Error("Configuração pública de autenticação inválida.");
  }
  return { url, chave };
}
