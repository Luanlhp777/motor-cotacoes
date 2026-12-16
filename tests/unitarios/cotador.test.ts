import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { processar } from "../../src/app/cotacoes/acoes";
import { hojeBrasilia } from "../../src/comercial/cotador";
import { criarCatalogo, entrada } from "./catalogo";

const db = vi.hoisted(() => ({
  auth:{getUser:vi.fn()}, from:vi.fn(), select:vi.fn(), eq:vi.fn(), maybeSingle:vi.fn(), rpc:vi.fn(),
  createClient: vi.fn(), emitir: vi.fn(), single: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/supabase/server", () => ({ criarClienteServidor:async () => db }));
vi.mock("@supabase/supabase-js", () => ({createClient:db.createClient}));
vi.mock("next/navigation", () => ({
  redirect:(url:string) => { throw new Error("redirect " + url); },
  notFound:() => { throw new Error("404"); },
}));
vi.mock("next/cache", () => ({revalidatePath:vi.fn()}));

const id = crypto.randomUUID();
const vendedor = { id:crypto.randomUUID(), nome:"Teste", papel:"vendedor", ativo:true, base_id:"loja",
  base:{nome:"Loja"}, whatsapp:"+5511990000000" };

function negocio() {
  const cliente = {id:crypto.randomUUID(),nome:"Pessoa",email:"privado@example.test",celular:"11900000000"};
  return {id, etapa_id:"novo_lead", veiculo:{ ...entrada, uf:"SP", placa:"ABC1234",
    id:crypto.randomUUID(), cliente_id:cliente.id, cliente }};
}
let n = negocio();
let catalogo = criarCatalogo();

function formulario() {
  const form = new FormData();
  form.set("data", entrada.data);
  form.set("plano", "simples");
  form.set("extra:simples", "x");
  form.set("adesao:simples", "0,00");
  form.set("adesao:completo", "1,23");
  form.set("cupom", "10");
  return form;
}

async function preparar(form: FormData) {
  const { previa } = await processar(id,form);
  if (!previa) throw new Error("Prévia ausente");
  form.set("pedido",previa.pedido);
  form.set("versao",previa.versao);
  form.set("acao","emitir");
  return previa;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_" + crypto.randomUUID());
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_local");
  catalogo = criarCatalogo();
  n = negocio();
  db.auth.getUser.mockResolvedValue({data:{user:{id:vendedor.id}}});
  db.from.mockImplementation((tabela:string) => {
    db.maybeSingle.mockResolvedValue({data:tabela === "perfis" ? vendedor : n});
    return db;
  });
  db.select.mockReturnValue(db);
  db.eq.mockReturnValue(db);
  db.rpc.mockResolvedValue({data:{catalogo,versao_catalogo:"1"}});
  db.createClient.mockReturnValue({rpc:db.emitir});
  db.emitir.mockReturnValue({single:db.single});
  db.single.mockResolvedValue({data:{cotacao_id:id,token_proposta:"interno"}});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

test.each(["calcular","emitir"])("recusa futuro antes da consulta e da gravação (%s)",async acao=>{
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(new Date("2027-01-01T02:59:59.999Z"));
  const f = formulario();
  f.set("data","2027-01-01");
  f.set("acao",acao);
  expect((await processar(id,f)).erro).toMatch(/futura/);
  expect(db.rpc).not.toHaveBeenCalled();
  expect(db.createClient).not.toHaveBeenCalled();
});

test.each([
  ["2027-01-01T03:00:00Z","2027-01-01","2027-01-08"],
  ["2026-01-01T02:59:59.999Z","2025-12-31","2026-01-07"],
  ["2026-01-01T03:00:00Z","2024-02-29","2024-03-07"],
])("R25 permite hoje e o passado em Brasília (%s)",async (agora,data,validade)=>{
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(new Date(agora));
  const f = formulario();
  f.set("data",data);
  expect((await preparar(f)).resultado.valida_ate).toBe(validade);
  await expect(processar(id,f)).rejects.toThrow("redirect /cotacoes/");
  expect(db.emitir).toHaveBeenCalledOnce();
});

test("data padrão usa Brasília na virada de dia UTC", () => {
  expect(hojeBrasilia(new Date("2026-10-01T02:59:59Z"))).toBe("2026-09-30");
});

test("seleciona plano, adicional, cupom e adesões, sem enviar catálogo ou contato privado", async () => {
  const previa = await preparar(formulario());
  expect(previa.resultado).toMatchObject({status:"ok", adesao_final_centavos:0, planos:[
    { selecionado:true, adicionais_centavos:5, mensalidade_original_centavos:100, mensalidade_final_centavos:95,
      adesao_final_centavos:0, servicos:["Reboque — 20 km","Seguro"] },
    { selecionado:false, mensalidade_final_centavos:185, adesao_final_centavos:123 },
  ]});
  expect(JSON.stringify(previa)).not.toMatch(/listas_de_veiculos|privado@example|11900000000|sb_secret/);
  expect(db.createClient).not.toHaveBeenCalled();
});

test("emissão recalcula e ignora preço, retrato, veículo, identidade e base do navegador", async () => {
  const f = formulario();
  await preparar(f);
  for (const chave of ["vendedor_id","base","mensalidade_final_centavos","retrato","veiculo","valor_fipe_centavos"]) {
    f.set(chave,"forjado");
  }
  await expect(processar(id,f)).rejects.toThrow("redirect /cotacoes/" + id);
  expect(db.rpc).toHaveBeenCalledTimes(2);
  expect(db.rpc).toHaveBeenCalledWith("catalogo_cotacao_versionado");
  expect(db.eq).toHaveBeenCalledWith("vendedor_id",vendedor.id);
  expect(db.createClient).toHaveBeenCalledWith("http://localhost:54321",expect.any(String),{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  });
  expect(db.emitir).toHaveBeenCalledWith("emitir_cotacao",expect.objectContaining({
    p_vendedor_id:vendedor.id,p_negociacao_id:id,
    p_resultado:expect.objectContaining({base:"loja",status:"ok",pedido:f.get("pedido")}),
  }));
  expect(JSON.stringify(db.emitir.mock.calls)).not.toMatch(/forjado|privado@example/);
  expect(db.emitir.mock.calls[0][1].p_resultado.planos[0].mensalidade_final_centavos).toBe(95);
});

test.each(["veículo","catálogo","cliente","cupom","versão"])("mudança de %s exige nova conferência", async campo => {
  const f = formulario();
  await preparar(f);
  if (campo === "veículo") n.veiculo.placa = "XYZ1234";
  if (campo === "catálogo") catalogo.tabelas[0].faixas[0].mensalidades.simples++;
  if (campo === "cliente") n.veiculo.cliente.nome = "Outro";
  if (campo === "cupom") f.set("cupom","15");
  if (campo === "versão") f.set("versao","falsa");
  const nova = await processar(id,f);
  expect(nova.aviso).toContain("Confira");
  expect(db.emitir).not.toHaveBeenCalled();
  f.set("versao",nova.previa!.versao);
  await expect(processar(id,f)).rejects.toThrow("redirect /cotacoes/");
});

test("fora da tabela envia motivo e nenhum plano", async () => {
  n.veiculo.marca = "Desconhecida";
  const f = formulario();
  await preparar(f);
  await expect(processar(id,f)).rejects.toThrow("redirect /cotacoes/");
  expect(db.emitir.mock.calls[0][1].p_resultado).toMatchObject({status:"fora_da_tabela",planos:[],motivo:"nao_coberto"});
});

test("erro do motor por adicionais conflitantes bloqueia emissão", async () => {
  const f = formulario();
  await preparar(f);
  f.append("extra:simples","y");
  expect((await processar(id,f)).erro).toContain("incompatíveis");
  expect(db.emitir).not.toHaveBeenCalled();
});

test("a perda de acesso após prévia bloqueia a emissão", async () => {
  const f = formulario();
  await preparar(f);
  db.auth.getUser.mockResolvedValue({data:{user:null}});
  await expect(processar(id,f)).rejects.toThrow("redirect /login");
  expect(db.emitir).not.toHaveBeenCalled();
});

test.each([{...vendedor,ativo:false},{...vendedor,papel:"administrador"}])(
  "perfil sem autorização de vendedor não confirma a prévia (%#)", async perfil => {
    const f = formulario();
    await preparar(f);
    db.from.mockImplementation(() => {
      db.maybeSingle.mockResolvedValue({data:perfil});
      return db;
    });
    await expect(processar(id,f)).rejects.toThrow("redirect /");
    expect(db.createClient).not.toHaveBeenCalled();
  },
);

test("base alterada após a prévia passa novamente pelo motor", async () => {
  const f = formulario();
  await preparar(f);
  db.from.mockImplementation((t:string) => {
    db.maybeSingle.mockResolvedValue({data:t === "perfis" ? {...vendedor,base_id:"outra"} : n});
    return db;
  });
  expect((await processar(id,f)).erro).toContain("Base não encontrada");
  expect(db.createClient).not.toHaveBeenCalled();
});

test("falha de catálogo na confirmação bloqueia o uso do preço da prévia", async () => {
  const f = formulario();
  await preparar(f);
  db.rpc.mockResolvedValue({data:null,error:{message:"interno"}});
  expect((await processar(id,f)).erro).toContain("catálogo");
  expect(db.createClient).not.toHaveBeenCalled();
});

test("negociação invisível por RLS não chega ao cliente privilegiado", async () => {
  const f = formulario();
  await preparar(f);
  db.from.mockImplementation((t:string) => {
    db.maybeSingle.mockResolvedValue({data:t === "perfis" ? vendedor : null});
    return db;
  });
  await expect(processar(id,f)).rejects.toThrow("404");
  expect(db.emitir).not.toHaveBeenCalled();
});

test("segredo ausente permite prévia e impede emissão", async () => {
  vi.stubEnv("SUPABASE_SECRET_KEY",undefined);
  const f = formulario();
  await preparar(f);
  expect((await processar(id,f)).erro).toContain("configuração");
  expect(db.createClient).not.toHaveBeenCalled();
});

test.each([undefined,null,1,0,"0","-1","01","1.0","9223372036854775808"])("falha fechada com versão inválida %s",async versao_catalogo=>{
  const f = formulario();
  await preparar(f);
  db.rpc.mockResolvedValue({data:{catalogo,versao_catalogo}});
  expect((await processar(id,f)).erro).toContain("catálogo");
  expect(db.emitir).not.toHaveBeenCalled();
});

test("a versão técnica vem da releitura, sem alterar o SHA comercial nem sair na prévia",async()=>{
  const f = formulario();
  const previa = await preparar(f);
  expect(JSON.stringify(previa)).not.toContain("versao_catalogo");
  f.set("_versao_catalogo","7");
  db.rpc.mockResolvedValue({data:{catalogo,versao_catalogo:"9007199254740993"}});
  await expect(processar(id,f)).rejects.toThrow("redirect /cotacoes/");
  expect(db.emitir.mock.calls[0][1].p_resultado._versao_catalogo).toBe("9007199254740993");
});

test.each(["23505","P3001","P3003","40001","40P01","55P03","outro"])("não retorna dados internos na falha %s", async code => {
  const f = formulario();
  await preparar(f);
  db.single.mockResolvedValue({error:{code,message:"interno"}});
  const r = await processar(id,f);
  expect(r.erro).toBeTruthy();
  expect(db.emitir).toHaveBeenCalledOnce();
  if (["P3003","40001","40P01","55P03"].includes(code)) expect(r.erro).toContain("Recalcule");
  expect(JSON.stringify(r)).not.toContain("interno");
});
