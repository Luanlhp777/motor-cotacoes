import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { afterAll, beforeAll, expect, test } from "vitest";
import { importarCatalogo } from "../../scripts/catalogo/importar";
import type { Documento } from "../../scripts/catalogo/linhas";
import { carregarCatalogo } from "../../src/infra/catalogo/postgres";
import { calcularCotacao, type Catalogo } from "../../src/domain/cotacao";
import { criarCatalogo, entrada } from "../unitarios/catalogo";

const db = new PGlite({ extensions: { btree_gist } });
const ler = (path: string) => readFileSync(path, "utf8");
const original = ler("reference/dados.json");
const { casos_de_conferencia: { casos } }: Documento = JSON.parse(original);
const vendedor = crypto.randomUUID();
const outro = crypto.randomUUID();
const inativo = crypto.randomUUID();
let catalogo: Catalogo;

async function usuario(id: string) {
  await db.exec("set role authenticated");
  await db.query("select set_config('test.uid',$1,false)", [id]);
}

async function rpc() {
  const r = await db.query<{ valor: {catalogo:Catalogo;versao_catalogo:string}|null }>(
    "select public.catalogo_cotacao_versionado() valor");
  const valor = r.rows[0].valor;
  if (valor) expect(valor.versao_catalogo).toMatch(/^[1-9]\d*$/);
  return valor?.catalogo ?? null;
}

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    grant usage on schema auth to authenticated;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid',true)::uuid$$;
  `);
  for (const arquivo of ["001_schema_inicial", "002_criar_negociacao", "003_catalogo_emissao",
    "004_administracao", "005_integridade_comercial", "006_datas_e_planos", "007_versionamento_catalogo",
    "008_exigir_versao_catalogo"]) {
    await db.exec(ler("supabase/migrations/" + arquivo + ".sql"));
  }
  try { await importarCatalogo(db, original); } catch { throw new Error("Falha na preparação do catálogo local."); }
  for (const id of [vendedor, outro, inativo]) {
    await db.query("insert into auth.users values ($1)", [id]);
    await db.query("insert into perfis select $1,'Teste','vendedor',id,$2,'+5511912345678' from bases limit 1",
      [id,id !== inativo]);
  }
  await usuario(vendedor);
  const dados = await rpc();
  if (!dados) throw new Error("Catálogo indisponível");
  catalogo = dados;
}, 60000);

afterAll(async () => { await db.close(); });

test("diagnóstico confirma as 17 tabelas, os quatro eventos, o modo estrito e os privilégios",async()=>{
  await db.exec("reset role");
  const d = await db.exec(ler("supabase/diagnosticos/007_versionamento_catalogo.sql"));
  expect(d[1].rows).toMatchObject([{linhas_esperado_1:1,exige_versao:true}]);
  expect(d[2].rows).toEqual([]);
  expect(d[3].rows).toHaveLength(3);
  expect(d[4].rows).toHaveLength(3);
  for (const papel of d[4].rows) expect(papel).toMatchObject({acesso_direto:false,insercao_direta:false});
  expect(d[5].rows).toEqual([{retratos_com_campo_tecnico:0}]);
});

test.each([
  ["regionais","nome"],["regionais_ufs","uf"],["bases","nome"],["bases_regionais","base_id"],
  ["categorias","nome"],["listas_de_veiculos","id"],["marcas_por_lista","marca"],
  ["servicos","nome"],["adicionais","nome"],["conflitos_adicionais","adicional_id"],
  ["planos","nome"],["planos_regionais","plano_id"],["planos_servicos","detalhe"],
  ["planos_adicionais","ordem"],["tabelas","nome"],["faixas","cobra_rastreador"],["mensalidades","valor_centavos"],
])("alteração em %s invalida e rollback restaura o contador",async (tabela,coluna)=>{
  await db.exec("reset role; begin");
  const versao = async()=>BigInt((await db.query<{v:string}>(
    "select versao::text v from cotacao_privado.versao_catalogo")).rows[0].v);
  const antes = await versao();
  try {
    if (tabela==="conflitos_adicionais") await db.exec("truncate public.conflitos_adicionais");
    else await db.exec(`update public.${tabela} set ${coluna}=${coluna}`);
    expect(await versao()).toBeGreaterThan(antes);
  } finally {
    await db.exec("rollback");
  }
  expect(await versao()).toBe(antes);
});

test("RPC reproduz exatamente o adaptador, sem o documento privado", async () => {
  await usuario(vendedor);
  expect(isDeepStrictEqual(catalogo, await carregarCatalogo(db))).toBe(true);
  const antigo = await db.query<{valor:Catalogo}>("select catalogo_cotacao() valor");
  expect(isDeepStrictEqual(catalogo,antigo.rows[0].valor)).toBe(true);
  expect(Object.keys(catalogo)).not.toContain("casos_de_conferencia");
  await expect(db.query("select 1 from cotacao_privado.importacoes")).rejects.toMatchObject({ code:"42501" });
});

test.each(casos)("RPC e motor — $id", ({ entrada, esperado, id }) => {
  try { expect(calcularCotacao(entrada, catalogo)).toMatchObject(esperado); }
  catch { throw new Error("Resultado divergente em " + id); }
});

test("a RPC não entrega dados a perfil ausente ou inativo, anônimo ou service_role", async () => {
  for (const id of [crypto.randomUUID(), inativo]) {
    await usuario(id);
    expect(await rpc() === null).toBe(true);
    expect((await db.query("select catalogo_cotacao() valor")).rows).toEqual([{valor:null}]);
  }
  for (const papel of ["anon", "service_role"]) {
    await db.exec("set role " + papel);
    await expect(rpc()).rejects.toMatchObject({code:"42501"});
    await expect(db.query("select catalogo_cotacao()")).rejects.toMatchObject({code:"42501"});
  }
});

test("permissões, falha ao criar proposta, rollback, emissão com e sem preço e retrato comercial", async () => {
  await db.exec("reset role");
  await db.exec(ler("supabase/tests/emissao.sql"));
});

test("emissão do motor confere a origem e congela valores e serviços no histórico", async () => {
  await db.exec(`begin; reset role;
    insert into categorias values ('c','Sintética','carro',9999);
    insert into planos values ('simples','Simples',null,'carro',1),('completo','Completo',null,'carro',2)`);
  try {
    await usuario(vendedor);
    const perfil = (await db.query<{base_id:string; nome:string}>(`
      select p.base_id, b.nome from perfis p join bases b on b.id=p.base_id where p.id=$1
    `,[vendedor])).rows[0];
    const veiculo = { tipo:entrada.tipo, marca:entrada.marca, modelo:entrada.modelo, ano_modelo:entrada.ano_modelo,
      placa:"ABC1D23", uf:"SP", valor_fipe_centavos:entrada.valor_fipe_centavos };
    const cliente = { nome:"Exemplo", celular:"11912345678", email:"teste@example.test" };
    const id = (await db.query<{id:string}>("select criar_negociacao(null,null,$1,$2) id",
      [JSON.stringify(cliente), JSON.stringify(veiculo)])).rows[0].id;
    const ids = (await db.query<{cliente_id:string; veiculo_id:string}>(
      "select cliente_id,veiculo_id from negociacoes where id=$1",[id])).rows[0];
    const sintetico = criarCatalogo();
    sintetico.bases[0].id = perfil.base_id;
    const r = calcularCotacao({ ...veiculo, base:perfil.base_id, data:entrada.data,
      plano:"simples", cupom_pct:10, adicionais:{simples:["x"]}, adesoes:{simples:0} }, sintetico);
    if (r.status !== "ok") throw new Error("Prévia sintética inválida");
    const origem = { ...ids, cliente:cliente.nome, vendedor:"Teste", whatsapp:"+5511912345678", base:perfil.nome };
    const pedido = crypto.randomUUID();
    const {rows:[{versao}]} = await db.query<{versao:string}>("select cotacao_privado.ler_versao_catalogo() versao");
    const emitir = () => db.query<{cotacao_id:string; token_proposta:string}>(
      "select * from emitir_cotacao($1,$2,$3)",[id,vendedor,JSON.stringify({...r,pedido,_origem:origem,_versao_catalogo:versao})]);
    await db.exec("update clientes set nome='Atualizado'; set role service_role; savepoint divergencia");
    await expect(emitir()).rejects.toMatchObject({code:"P3001"});
    await db.exec("rollback to divergencia");
    origem.cliente = "Atualizado";
    const q = (await emitir()).rows[0];
    expect(Boolean(q.token_proposta)).toBe(true);
    await db.exec("savepoint repeticao");
    await expect(emitir()).rejects.toMatchObject({code:"23505"});
    await db.exec("rollback to repeticao");
    await usuario(vendedor);
    await db.exec("update clientes set nome='Posterior'; update veiculos set valor_fipe_centavos=200");
    const registro = (await db.query<{retrato:Record<string,unknown>}>(`
      select q.retrato from cotacoes q join propostas p on p.cotacao_id=q.id where q.id=$1
    `,[q.cotacao_id])).rows;
    expect(registro).toHaveLength(1);
    const retrato = registro[0].retrato;
    expect(retrato).not.toHaveProperty("_origem");
    expect(retrato).not.toHaveProperty("_versao_catalogo");
    expect(retrato.cliente).toEqual({nome:"Atualizado"});
    expect(retrato.veiculo).toEqual(r.veiculo);
    expect(retrato.planos).toEqual(r.planos);
    expect(retrato.nome_base === perfil.nome).toBe(true);
    await usuario(outro);
    expect((await db.query("select id from cotacoes where id=$1",[q.cotacao_id])).rows).toHaveLength(0);
    expect((await db.query("select 1 from propostas where cotacao_id=$1",[q.cotacao_id])).rows).toHaveLength(0);
  } finally {
    await db.exec("rollback");
  }
});

test("rejeita veículo divergente, impede repetir o pedido e preserva o histórico sob RLS", async () => {
  await usuario(vendedor);
  const veiculo = { tipo:"caminhao", marca:"Teste", modelo:"Carga", ano_modelo:2020,
    placa:"ABC1234", uf:"SP", valor_fipe_centavos:12345 };
  const cliente = { nome:"Exemplo", celular:"11912345678", email:"teste@example.test" };
  const n = (await db.query<{ id: string }>("select criar_negociacao(null,null,$1,$2) id",
    [JSON.stringify(cliente), JSON.stringify(veiculo)])).rows[0].id;
  const perfil = (await db.query<{base_id:string}>("select base_id from perfis where id=$1",[vendedor])).rows[0];
  const {rows:[{versao}]} = await db.query<{versao:string}>("select cotacao_privado.ler_versao_catalogo() versao");
  const resultado = { veiculo, _versao_catalogo:versao, base:perfil.base_id, data:"2026-09-01", valida_ate:"2026-09-08",
    regional:"r", nome_regional:"R", tabela:"t", nome_tabela:"T", categoria:"t",
    pedido:crypto.randomUUID(), status:"fora_da_tabela", motivo:"sem_faixa", planos:[], teto_centavos:null, cobre_desde:null };
  const emitir = () => db.query("select * from emitir_cotacao($1,$2,$3)", [n,vendedor,JSON.stringify(resultado)]);
  await expect(emitir()).rejects.toMatchObject({code:"42501"});
  await db.exec("update veiculos set valor_fipe_centavos=12346; set role service_role");
  await expect(emitir()).rejects.toMatchObject({code:"P3001"});
  expect((await db.query("select id from cotacoes")).rows).toHaveLength(0);
  veiculo.valor_fipe_centavos = 12346;
  await emitir();
  await expect(emitir()).rejects.toMatchObject({code:"23505"});
  await db.exec("reset role");
  for (const sql of ["update cotacoes set retrato='{}'", "delete from cotacoes", "truncate cotacoes cascade"]) {
    await expect(db.exec(sql)).rejects.toMatchObject({code:"55000"});
  }
  await usuario(outro);
  expect((await db.query("select id from cotacoes")).rows).toHaveLength(0);
  await usuario(vendedor);
  await db.exec("update veiculos set modelo='Outro'; update clientes set nome='Outra pessoa'");
  const linhas = await db.query("select retrato from cotacoes");
  expect(linhas.rows).toMatchObject([{retrato:{veiculo:{modelo:"Carga"},cliente:{nome:"Exemplo"}}}]);
  expect((await db.query("select 1 from propostas")).rows).toHaveLength(0);
});
