import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { criarClienteNavegador } from "../../src/lib/supabase/browser";
import { criarClienteServidor } from "../../src/lib/supabase/server";
import { proxy } from "../../src/proxy";

vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/supabase/config", () => ({
  configuracaoSupabase: () => ({ url: "https://local.invalid", chave: "teste" }),
}));
vi.mock("next/headers", () => ({ cookies: async () => loja }));
// Isola as duas compilações simuladas sem substituir a serialização do SDK.
vi.mock("@supabase/ssr", async importar => {
  const sdk = await importar<typeof import("@supabase/ssr")>();
  return {
    ...sdk,
    createBrowserClient: (url: string, chave: string, opcoes: object) =>
      sdk.createBrowserClient(url, chave, { ...opcoes, isSingleton: false }),
  };
});

let loja: NextResponse["cookies"];
const dados = { email: "teste@example.invalid", password: "simulada" };
const usuario = { id: "local", email: dados.email };
const codificar = (valor: unknown) => Buffer.from(JSON.stringify(valor)).toString("base64url");

function sessao(grande: boolean) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: [codificar({ alg: "HS256", typ: "JWT" }),
      codificar({ sub: usuario.id, exp }), codificar("simulada")].join("."),
    refresh_token: "local", expires_in: 3600, expires_at: exp, token_type: "bearer",
    user: { ...usuario, user_metadata: { texto: grande ? "a".repeat(6000) : "" } },
  };
}

beforeEach(() => {
  loja = new NextResponse().cookies;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.includes("/token?grant_type=password")) return Response.json(sessao(true));
    if (url.includes("/token?grant_type=refresh_token")) return Response.json(sessao(false));
    if (url.includes("/logout")) return new Response(null, { status: 204 });
    if (url.endsWith("/user")) return Response.json(usuario);
    throw new Error("Requisição inesperada no teste local.");
  }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe.each(["development", "production"] as const)("cookies em %s", ambiente => {
  const secure = ambiente === "production";
  beforeEach(() => { vi.stubEnv("NODE_ENV", ambiente); });

  test("Server Action grava e expira todos os fragmentos com os atributos corretos", async () => {
    const cliente = await criarClienteServidor("escrita");
    expect((await cliente.auth.signInWithPassword(dados)).error).toBeNull();
    const partes = loja.getAll();
    expect(partes.length).toBeGreaterThan(1);
    for (const parte of partes) {
      expect(parte.name).toMatch(/\.\d+$/);
      expect(parte).toMatchObject({ path: "/", secure, httpOnly: false, sameSite: "lax" });
      expect(parte.maxAge).toBeGreaterThan(0);
    }
    const outraRequisicao = await criarClienteServidor("escrita");
    expect((await outraRequisicao.auth.signOut({ scope: "local" })).error).toBeNull();
    for (const { name } of partes) {
      expect(loja.get(name)).toMatchObject({
        value: "", maxAge: 0, path: "/", secure, sameSite: "lax", httpOnly: false,
      });
    }
  });

  test("o proxy renova sessão próxima do vencimento e elimina os fragmentos anteriores", async () => {
    const cliente = await criarClienteServidor("escrita");
    await cliente.auth.signInWithPassword(dados);
    const partes = loja.getAll();
    expect(partes.length).toBeGreaterThan(1);
    const chave = partes[0].name.replace(/\.\d+$/, "");
    const antiga = "base64-" + codificar({ ...sessao(true), expires_at: 1 });
    const req = new NextRequest(secure ? "https://localhost/" : "http://localhost/");
    let inicio = 0;
    for (const [indice, parte] of partes.entries()) {
      const fim = indice === partes.length - 1 ? antiga.length : inicio + parte.value.length;
      req.cookies.set(parte.name, antiga.slice(inicio, fim));
      inicio = fim;
    }
    const res = await proxy(req);
    expect(res.cookies.get(chave)).toMatchObject({ secure, path: "/", sameSite: "lax", httpOnly: false });
    expect(req.cookies.get(chave)?.value).toBe(res.cookies.get(chave)?.value);
    for (const { name } of partes) {
      expect(req.cookies.has(name)).toBe(false);
      expect(res.cookies.get(name)).toMatchObject({ maxAge: 0, secure, path: "/", sameSite: "lax" });
    }
    expect(res.headers.get("cache-control")).toContain("private");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("pragma")).toBe("no-cache");
    expect(res.headers.get("expires")).toBe("0");
  });

  test("o navegador serializa login e logout sem bloquear a leitura pelo SDK", async () => {
    const gravacoes: string[] = [];
    const atuais = new Map<string, string>();
    const documento = {
      visibilityState: "hidden",
      get cookie() { return [...atuais.values()].join("; "); },
      set cookie(linha: string) {
        gravacoes.push(linha);
        const par = linha.split(";")[0];
        const nome = par.split("=")[0];
        if (linha.includes("Max-Age=0")) atuais.delete(nome);
        else atuais.set(nome, par);
      },
    };
    vi.stubGlobal("document", documento);
    vi.stubGlobal("window", Object.assign(new EventTarget(), {
      document: documento, location: new URL(secure ? "https://localhost/" : "http://localhost/"),
    }));
    const navegador = criarClienteNavegador();
    try {
      expect((await navegador.auth.signInWithPassword(dados)).error).toBeNull();
      expect(atuais.size).toBeGreaterThan(1);
      const total = atuais.size;
      expect((await navegador.auth.signOut({ scope: "local" })).error).toBeNull();
      expect(atuais.size).toBe(0);
      expect(gravacoes.filter(l => l.includes("Max-Age=0")).length).toBe(total);
      for (const linha of gravacoes) {
        const atributos = linha.split("; ").slice(1);
        expect(atributos.includes("Secure")).toBe(secure);
        expect(atributos).toContain("SameSite=Lax");
        expect(atributos).toContain("Path=/");
        expect(atributos).not.toContain("HttpOnly");
      }
    } finally {
      await navegador.auth.dispose();
    }
  });
});
