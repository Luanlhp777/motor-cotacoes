import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { etapas } from "../../src/comercial/dados";

const db = new PGlite({ extensions: { btree_gist } });
const [vendedor, outro, admin, inativo] = [1,2,3,4].map(i => "00000000-0000-4000-8000-00000000000" + i);
const cliente = { nome: "Ana Teste", celular: "11912345678", email: "ana@example.test", vendedor_id: outro };
const veiculo = { tipo: "carro", placa: "ABC1D23", marca: "Teste", modelo: "Teste", ano_modelo: 2020,
  uf: "SP", valor_fipe_centavos: 1234567, vendedor_id: outro };
const entrar = (id: string) => db.query("select set_config('test.uid', $1, false)", [id]);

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
  for (const arquivo of ["001_schema_inicial", "002_criar_negociacao"]) {
    await db.exec(readFileSync("supabase/migrations/" + arquivo + ".sql", "utf8"));
  }
  await db.exec("insert into bases values ('teste','Teste','interno')");
  for (const id of [vendedor, outro, admin, inativo]) {
    await db.query("insert into auth.users values ($1)", [id]);
    await db.query("insert into perfis values ($1,'Teste',$2,'teste',$3,'+5511912345678')",
      [id, id === admin ? "administrador" : "vendedor", id !== inativo]);
  }
  for (const [i, etapa] of etapas.entries()) {
    await db.query("insert into etapas_funil values ($1,$2,$3,$4)", [etapa, etapa, i, i >= 3 ? etapa : null]);
  }
}, 60000);

beforeEach(async () => {
  await db.exec("reset role; delete from negociacoes; delete from veiculos; delete from clientes; set role authenticated");
  await entrar(vendedor);
});
afterAll(async () => { await db.close(); });

async function criar(c: string | null = null, v: string | null = null, dados = veiculo) {
  const r = await db.query<{ id: string }>("select criar_negociacao($1,$2,$3,$4) as id",
    [c, v, c ? null : JSON.stringify(cliente), v ? null : JSON.stringify(dados)]);
  return r.rows[0].id;
}

async function consultar() {
  return (await db.query<{cliente_id: string; veiculo_id: string; etapa_id: string; vendedor_id: string}>(
    "select * from negociacoes")).rows;
}

async function totais() {
  return (await db.query(`select (select count(*)::int from clientes) c,
    (select count(*)::int from veiculos) v, (select count(*)::int from negociacoes) n`)).rows[0];
}

test("cria em novo_lead com proprietário da sessão e preserva centavos", async () => {
  const id = await criar();
  expect(await consultar()).toMatchObject([{ id, etapa_id: "novo_lead", vendedor_id: vendedor }]);
  expect((await db.query("select * from veiculos")).rows).toMatchObject([{ ...veiculo, vendedor_id: vendedor }]);
  expect((await db.query("select * from clientes")).rows).toMatchObject([{ ...cliente, vendedor_id: vendedor }]);
});

test("reutiliza cliente com veículo existente ou novo", async () => {
  await criar();
  const [n] = await consultar();
  await criar(n.cliente_id, n.veiculo_id);
  await criar(n.cliente_id, null, { ...veiculo, placa: "XYZ1234" });
  expect(await totais()).toEqual({ c: 1, v: 2, n: 3 });
});

test("impede combinar veículo e cliente distintos da mesma carteira", async () => {
  await criar(); await criar();
  const [a,b] = await consultar();
  await expect(criar(a.cliente_id, b.veiculo_id)).rejects.toMatchObject({code:"42501"});
  expect(await totais()).toEqual({ c: 2, v: 2, n: 2 });
});

test("RLS impede consulta, alteração e reaproveitamento por outro vendedor", async () => {
  await criar();
  const [n] = await consultar();
  await entrar(outro);
  expect(await totais()).toEqual({ c: 0, v: 0, n: 0 });
  for (const sql of ["update negociacoes set etapa_id='venda'", "update clientes set nome='Outro'", "update veiculos set uf='RJ'"]) {
    expect((await db.query(sql)).affectedRows).toBe(0);
  }
  await expect(criar(n.cliente_id, n.veiculo_id)).rejects.toMatchObject({code:"42501"});
  await criar();
  const [proprio] = await consultar();
  await expect(criar(proprio.cliente_id, n.veiculo_id)).rejects.toMatchObject({code:"42501"});
});

test.each([admin, inativo])("RPC recusa administrador ou inativo %s", async id => {
  await entrar(id);
  await expect(criar()).rejects.toMatchObject({code:"42501"});
});

test("anon não tem permissão de execução", async () => {
  await db.exec("set role anon");
  await expect(criar()).rejects.toMatchObject({code:"42501"});
});

test("falha no veículo desfaz cliente", async () => {
  await expect(criar(null, null, { ...veiculo, uf: "ZZ" })).rejects.toMatchObject({ code:"22023" });
  expect(await totais()).toEqual({ c: 0, v: 0, n: 0 });
});

test("falha no último insert reverte ambos os cadastros", async () => {
  await db.exec("reset role; delete from etapas_funil where id='novo_lead'; set role authenticated");
  try {
    await expect(criar()).rejects.toMatchObject({ code:"23503" });
    expect(await totais()).toEqual({ c: 0, v: 0, n: 0 });
  } finally {
    await db.exec("reset role; insert into etapas_funil values ('novo_lead','Novo lead',0,null)");
  }
});

test("edita cadastros e percorre as cinco etapas mantendo vínculos", async () => {
  await criar();
  const [n] = await consultar();
  await db.exec("update clientes set nome='Outra Pessoa'; update veiculos set uf='RJ'");
  expect((await db.query("select nome,uf from clientes join veiculos on clientes.id=cliente_id")).rows)
    .toEqual([{nome:"Outra Pessoa", uf:"RJ"}]);
  for (const etapa of etapas) {
    await db.query("update negociacoes set etapa_id=$1", [etapa]);
    expect(await consultar()).toEqual([{ ...n, etapa_id: etapa }]);
  }
  await expect(db.query("update negociacoes set etapa_id='ausente'")).rejects.toMatchObject({code:"23503"});
});
