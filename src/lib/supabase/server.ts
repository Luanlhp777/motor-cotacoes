import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { configuracaoSupabase } from "./config";
import { opcoesCookiesSessao } from "./cookies";

export async function criarClienteServidor(modo: "leitura" | "escrita" = "leitura") {
  const loja = await cookies();
  const { url, chave } = configuracaoSupabase();
  return createServerClient(url, chave, {
    cookieOptions: opcoesCookiesSessao(),
    cookies: {
      getAll: () => loja.getAll(),
      setAll(alteracoes) {
        // Server Components só leem cookies. O proxy persiste a renovação.
        if (modo === "leitura") return;
        for (const { name, value, options } of alteracoes) {
          loja.set(name, value, options);
        }
      },
    },
  });
}
