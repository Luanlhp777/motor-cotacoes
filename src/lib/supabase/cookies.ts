import type { CookieOptions } from "@supabase/ssr";

export function opcoesCookiesSessao(): CookieOptions {
  return {
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    // O cliente de navegador do Supabase SSR também lê e renova a sessão.
    httpOnly: false,
  };
}
