import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "../../src/proxy";
import { buscarProposta, linkParaVendedor, origemPublica } from "../../src/comercial/proposta";
import type { Retrato } from "../../src/comercial/cotador";

const db = vi.hoisted(() => ({
  criar:vi.fn(), sessao:vi.fn(), from:vi.fn(), select:vi.fn(), eq:vi.fn(), is:vi.fn(), gte:vi.fn(), maybeSingle:vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@supabase/supabase-js", () => ({createClient:db.criar}));
vi.mock("@supabase/ssr", () => ({createServerClient:db.sessao}));

const token = crypto.randomUUID();
const id = crypto.randomUUID();
const vendedor = crypto.randomUUID();
const hoje = "2026-12-21";
const cotacao = {
  emitida_em:"2026-12-14T15:00:00Z",
  status:"ok", estado:"ok", validade:hoje, valida_ate:hoje, data:"2026-12-14", numero:32,
  cliente:"Exemplo", vendedor:"Consultora", whatsapp:"+5511990000000", marca:"Acme", modelo:"X",
  ano:2021, uf:"SP", fipe:7050100, participacao:345000, bps:null, rastreador:false,
  email:"privado@example.test", celular:"telefone-privado", pedido:"id-interno", tabela:"tabela-interna",
  planos:[{nome:"Completo", selecionado:true, plano:"id-interno", servicos:["Guincho — 123 km"],
    adesao_final_centavos:0, mensalidade_final_centavos:12345, cupom_pct:10, adicionais:[
      {id:"id-interno",nome:"Vidros",marcado:true,preco_centavos:2900},
      {nome:"Ignorado",marcado:false,preco_centavos:100},
    ]}],
};
const proposta = { token, status:"ok", revogada_em:null, cotacao };
const ctx = {db,vendedor:{id:vendedor,papel:"vendedor",ativo:true}} as unknown as Parameters<typeof linkParaVendedor>[0];
const retrato = {status:"ok",cotado_por:vendedor,valida_ate:hoje,data:cotacao.data,emitida_em:cotacao.emitida_em} as Retrato;

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(new Date("2026-12-22T02:59:59.999Z"));
  vi.stubEnv("APP_ORIGIN","https://motor.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY","sb_publishable_local");
  vi.stubEnv("SUPABASE_SECRET_KEY","sb_secret_" + crypto.randomUUID());
  for (const fn of [db.criar,db.from,db.select,db.eq,db.is,db.gte]) fn.mockReturnValue(db);
  db.maybeSingle.mockResolvedValue({data:proposta});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

test("apenas a rota pública de proposta dispensa sessão e aplica cabeçalhos de privacidade", async () => {
  const res = await proxy(new NextRequest("https://motor.example.test/proposta/" + token));
  expect(db.sessao).not.toHaveBeenCalled();
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  expect(res.headers.get("x-robots-tag")).toContain("noindex");
  db.sessao.mockReturnValue({auth:{getClaims:vi.fn()}});
  await proxy(new NextRequest("https://motor.example.test/cotacoes/" + id));
  expect(db.sessao).toHaveBeenCalledTimes(1);
});

test.each(["", "invalido", token+"x", "00000000-0000-0000-0000-000000000000", "../"+token])
("token malformado é bloqueado antes da consulta (%#)", async t => {
  expect(await buscarProposta(t)).toBeNull();
  expect(db.criar).not.toHaveBeenCalled();
});

test("último instante de Brasília aceita retrato, preserva centavos e limita a projeção", async () => {
  const p = await buscarProposta(token);
  expect(db.criar.mock.calls[0][2].auth).toEqual({
    persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,
  });
  expect(db.from).toHaveBeenCalledExactlyOnceWith("propostas");
  expect(db.eq).toHaveBeenCalledWith("token",token);
  expect(db.is).toHaveBeenCalledWith("revogada_em",null);
  expect(db.gte).toHaveBeenCalledWith("cotacao.valida_ate",hoje);
  expect(db.select.mock.calls[0][0]).not.toMatch(/\*|email|celular|(?:^|,)retrato[,)]/);
  expect(p?.planos).toEqual([{nome:"Completo", escolhido:true, mensalidade:12345, adesao:0,
    cupom:10, servicos:["Guincho — 123 km"], adicionais:[{nome:"Vidros",preco:2900}]}]);
  expect(JSON.stringify(p)).not.toMatch(/privado|interno|interna|Ignorado|token|sb_secret/);
  expect(db.sessao).not.toHaveBeenCalled();
});

test("meia-noite de Brasília encerra acesso e compartilhamento", async () => {
  vi.setSystemTime(new Date("2026-12-22T03:00:00.000Z"));
  expect(await buscarProposta(token)).toBeNull();
  expect(await linkParaVendedor(ctx,id,retrato)).toBeNull();
});

test.each([null, {...proposta, revogada_em:hoje}, {...proposta,status:"revogada"},
  {...proposta,cotacao:null}, {...proposta,cotacao:{...cotacao,estado:"fora_da_tabela"}},
  {...proposta,cotacao:{...cotacao,status:"fora_da_tabela"}},
  {...proposta,cotacao:{...cotacao,planos:[]}}, {...proposta,cotacao:{...cotacao,whatsapp:"invalido"}},
  {...proposta,cotacao:{...cotacao,validade:"2099-01-01"}},
])("ausência, revogação ou dados inconsistentes não retornam dados comerciais (%#)", async data => {
  db.maybeSingle.mockResolvedValue({data});
  expect(await buscarProposta(token)).toBeNull();
});

test.each([
  ["2026-12-22","2026-12-29","2026-12-22T14:00:00Z"],
  ["2026-12-14",hoje,"2026-12-14T02:59:59Z"],
  ["2026-12-14","2026-12-22",cotacao.emitida_em],
  ["2026-12-14","2026-12-32",cotacao.emitida_em],
  ["2026-02-29","2026-03-08",cotacao.emitida_em],
  ["2026-12-14",hoje,"invalida"],
])("bloqueia data, emissão ou validade inconsistente (%#)",async (data,validade,emitida_em)=>{
  const datas = {data,emitida_em,valida_ate:validade};
  db.maybeSingle.mockResolvedValue({data:{...proposta,cotacao:{...cotacao,...datas,validade}}});
  expect(await buscarProposta(token)).toBeNull();
  expect(await linkParaVendedor(ctx,id,{...retrato,...datas})).toBeNull();
});

test("falha do servidor mantém resposta pública genérica", async () => {
  db.maybeSingle.mockRejectedValue(new Error("detalhe privado"));
  expect(await buscarProposta(token)).toBeNull();
  vi.stubEnv("SUPABASE_SECRET_KEY",undefined);
  expect(await buscarProposta(token)).toBeNull();
  expect(db.criar).toHaveBeenCalledTimes(1);
});

test("link privado exige titularidade e usa apenas a sessão com RLS", async () => {
  expect(await linkParaVendedor(ctx,id,retrato)).toBe("https://motor.example.test/proposta/"+token);
  expect(db.criar).not.toHaveBeenCalled();
  expect(db.eq).toHaveBeenCalledWith("cotacao_id",id);
  expect(db.eq).toHaveBeenCalledWith("vendedor_id",vendedor);
  expect(db.is).toHaveBeenCalledWith("revogada_em",null);
});

test("nenhuma ação para fora da tabela, outro vendedor, administrador ou inativo", async () => {
  expect(await linkParaVendedor(ctx,id,{...retrato,status:"fora_da_tabela"} as Retrato)).toBeNull();
  expect(await linkParaVendedor(ctx,id,{...retrato,cotado_por:crypto.randomUUID()})).toBeNull();
  for (const perfil of [{ativo:false},{papel:"administrador"}]) {
    const restrito = {...ctx,vendedor:{...ctx.vendedor,...perfil}} as typeof ctx;
    expect(await linkParaVendedor(restrito,id,retrato)).toBeNull();
  }
  expect(db.from).not.toHaveBeenCalled();
});

test.each([null,{...proposta,revogada_em:hoje},{...proposta,token:"errado"}])
("histórico omite ações para proposta indisponível (%#)", async data => {
  db.maybeSingle.mockResolvedValue({data});
  expect(await linkParaVendedor(ctx,id,retrato)).toBeNull();
});

test.each(["http://externo.test", "https://externo.test/pasta", "javascript:teste", "https://usuario@externo.test"])
("configuração de origem rejeitada (%#)", valor => {
  vi.stubEnv("APP_ORIGIN",valor);
  expect(origemPublica()).toBeNull();
});

test("origem local, domínio explícito e implantação Vercel", () => {
  vi.stubEnv("APP_ORIGIN","http://localhost:3000/");
  expect(origemPublica()).toBe("http://localhost:3000");
  vi.stubEnv("APP_ORIGIN",undefined);
  vi.stubEnv("VERCEL_ENV","preview");
  vi.stubEnv("VERCEL_URL","motor.example.test");
  expect(origemPublica()).toBe("https://motor.example.test");
  vi.stubEnv("VERCEL_ENV","production");
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL","publico.example.test");
  expect(origemPublica()).toBe("https://publico.example.test");
});
