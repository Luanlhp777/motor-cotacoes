import { createServerClient, type SetAllCookies } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { configuracaoSupabase } from "./lib/supabase/config";
import { opcoesCookiesSessao } from "./lib/supabase/cookies";

export async function proxy(request: NextRequest) {
  if ((request.method === "GET" || request.method === "HEAD") &&
    /^\/proposta\/[^/]+\/?$/.test(request.nextUrl.pathname)) {
    const resposta = NextResponse.next();
    resposta.headers.set("Cache-Control", "private, no-store, max-age=0");
    resposta.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
    resposta.headers.set("Referrer-Policy", "no-referrer");
    resposta.headers.set("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'none'");
    return resposta;
  }
  const pendentes: Parameters<SetAllCookies>[0] = [];
  const protecao = new Headers();
  const { url, chave } = configuracaoSupabase();
  const supabase = createServerClient(url, chave, {
    cookieOptions: opcoesCookiesSessao(),
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(alteracoes, headers) {
        for (const { name, value, options } of alteracoes) {
          if (options.maxAge === 0) request.cookies.delete(name);
          else request.cookies.set(name, value);
        }
        pendentes.push(...alteracoes);
        // O SDK pode enviar os cabeçalhos apenas no primeiro lote.
        for (const [nome, valor] of Object.entries(headers)) protecao.set(nome, valor);
      },
    },
  });

  // A autorização ocorre junto aos dados, mesmo quando o proxy não é executado.
  await supabase.auth.getClaims();
  const resposta = NextResponse.next({ request });
  for (const { name, value, options } of pendentes) resposta.cookies.set(name, value, options);
  protecao.forEach((valor, nome) => resposta.headers.set(nome, valor));
  if (!protecao.has("Cache-Control")) resposta.headers.set("Cache-Control", "private, no-store");
  return resposta;
}

export const config = {
  matcher: ["/proposta/:token", "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
