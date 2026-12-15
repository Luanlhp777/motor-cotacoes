import { NextRequest } from "next/server";
import type { CookieMethodsServer } from "@supabase/ssr";
import { expect, test, vi } from "vitest";
import { proxy } from "../../src/proxy";

const renovar = vi.hoisted(() => vi.fn());
vi.mock("../../src/lib/supabase/config", () => ({
  configuracaoSupabase: () => ({ url: "http://localhost", chave: "teste" }),
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _chave: string, opcoes: { cookies: CookieMethodsServer }) => ({
    auth: { getClaims: () => renovar(opcoes.cookies) },
  }),
}));

test("renovação repassa cookies à página e ao navegador, sem cache compartilhado", async () => {
  const requisicao = new NextRequest("http://localhost/", { headers: { cookie: "sessao=antiga" } });
  renovar.mockImplementationOnce(async (cookies: CookieMethodsServer) => {
    expect(await cookies.getAll()).toContainEqual({ name: "sessao", value: "antiga" });
    await cookies.setAll?.([{ name: "sessao", value: "nova", options: { path: "/", secure: true } }],
      { Pragma: "no-cache", Expires: "0" });
  });
  const resposta = await proxy(requisicao);
  expect(requisicao.cookies.get("sessao")?.value).toBe("nova");
  expect(resposta.cookies.get("sessao")).toMatchObject({ value: "nova", secure: true });
  expect(resposta.headers.get("cache-control")).toContain("no-store");
  expect(resposta.headers.get("pragma")).toBe("no-cache");
  expect(resposta.headers.get("expires")).toBe("0");
});

test("proxy sem sessão permite que a página decida o acesso", async () => {
  renovar.mockResolvedValueOnce({ data: null, error: null });
  const resposta = await proxy(new NextRequest("http://localhost/login"));
  expect(resposta.headers.get("location")).toBeNull();
  expect(resposta.cookies.getAll()).toHaveLength(0);
  expect(resposta.headers.get("cache-control")).toBe("private, no-store");
});

test("preserva os cabeçalhos do primeiro lote e remove fragmentos obsoletos", async () => {
  const req = new NextRequest("https://localhost/", { headers: { cookie: "sessao.0=a; sessao.1=b" } });
  renovar.mockImplementationOnce(async (cookies: CookieMethodsServer) => {
    await cookies.setAll?.([
      { name: "sessao.0", value: "", options: { maxAge: 0, path: "/" } },
      { name: "sessao.1", value: "", options: { maxAge: 0, path: "/" } },
    ], { "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
      Pragma: "no-cache", Expires: "0" });
    await cookies.setAll?.([{ name: "sessao", value: "nova", options: { path: "/" } }], {});
  });
  const res = await proxy(req);
  expect(req.cookies.getAll()).toEqual([{ name: "sessao", value: "nova" }]);
  expect(res.cookies.get("sessao.0")?.maxAge).toBe(0);
  expect(res.cookies.get("sessao.1")?.maxAge).toBe(0);
  expect(res.cookies.get("sessao")?.value).toBe("nova");
  expect(res.headers.get("cache-control")).toBe("private, no-cache, no-store, must-revalidate, max-age=0");
  expect(res.headers.get("pragma")).toBe("no-cache");
  expect(res.headers.get("expires")).toBe("0");
});
