"use client";

import { createBrowserClient } from "@supabase/ssr";
import { configuracaoSupabase } from "./config";
import { opcoesCookiesSessao } from "./cookies";

export function criarClienteNavegador() {
  const { url, chave } = configuracaoSupabase();
  return createBrowserClient(url, chave, { cookieOptions: opcoesCookiesSessao() });
}
