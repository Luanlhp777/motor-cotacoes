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
  for (const arquivo of ["001_schema_inicial", "002_criar_negociacao", "003_catalogo_emissao",
    "004_administracao"]) {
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
  await entrar(vendedor);
  await db.exec(`
    insert into clientes (nome,celular,email) values ('X','0','x');
    insert into veiculos (cliente_id,placa,tipo,marca,modelo,valor_fipe_centavos)
      select id,'x','carro','-','-',0 from clientes;
  `);
  const legado = "select to_jsonb(c) cliente, to_jsonb(v) veiculo from clientes c join veiculos v on v.cliente_id=c.id";
  const antes = (await db.query(legado)).rows;
  const diagnostico = await db.exec(readFileSync("supabase/diagnosticos/005_integridade_comercial.sql", "utf8"));
  expect(diagnostico[1].rows).toMatchObject([{ nome_invalido:1, celular_invalido:1, email_invalido:1 }]);
  expect(diagnostico[2].rows).toMatchObject([{ placa_invalida:1, ano_invalido:1, uf_invalida:1 }]);
  await db.exec(readFileSync("supabase/migrations/005_integridade_comercial.sql", "utf8"));
  expect((await db.query(legado)).rows).toEqual(antes);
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

test("inserção direta usa os defaults da sessão e permite editar somente os campos comerciais", async () => {
  await db.exec(`
    insert into clientes (nome,celular,email) values ('Érica Souza','11912345678','teste@example.test');
    insert into veiculos (cliente_id,placa,tipo,marca,modelo,ano_modelo,valor_fipe_centavos,uf)
      select id,'XYZ1234','carro','Marca','1',2020,0,'SP' from clientes;
    insert into negociacoes (cliente_id,veiculo_id) select cliente_id,id from veiculos;
  `);
  const [n] = await consultar();
  expect(n).toMatchObject({ vendedor_id:vendedor, etapa_id:"novo_lead" });
  expect((await db.query(`
    select c.id <> v.id and v.id <> n.id and c.vendedor_id = auth.uid()
      and v.vendedor_id = auth.uid() and c.criado_em = n.criada_em as gerados
    from negociacoes n join clientes c on n.cliente_id=c.id join veiculos v on v.id=n.veiculo_id
  `)).rows).toEqual([{ gerados:true }]);
  await db.exec(`
    update clientes set nome='Nome Editado', celular='21912345678', email='novo@example.test';
    update veiculos set placa='ABC1D23', tipo='moto', marca='Nova', modelo='M2',
      ano_modelo=2021, valor_fipe_centavos=150, uf='RJ';
  `);
  expect(await consultar()).toEqual([n]);
  expect((await db.query("select nome,modelo from clientes join veiculos on clientes.id=cliente_id")).rows)
    .toEqual([{nome:"Nome Editado",modelo:"M2"}]);
});

const protegidas = [
  ["clientes","id"], ["clientes","vendedor_id"], ["clientes","criado_em"],
  ["veiculos","id"], ["veiculos","vendedor_id"], ["veiculos","cliente_id"],
  ["negociacoes","id"], ["negociacoes","vendedor_id"], ["negociacoes","criada_em"],
  ["negociacoes","cliente_id"], ["negociacoes","veiculo_id"],
] as const;

test.each(protegidas)("protege %s.%s inclusive contra reatribuição administrativa", async (tabela,coluna) => {
  await criar();
  const valor = coluna.startsWith("criad") ? "now() - interval '1 year'"
    : coluna === "vendedor_id" ? "'"+outro+"'" : "gen_random_uuid()";
  for (const ator of [vendedor,admin]) {
    await entrar(ator);
    await expect(db.query(`update ${tabela} set ${coluna}=${valor}`)).rejects.toMatchObject({code:"42501"});
    if (!["cliente_id","veiculo_id"].includes(coluna)) {
      await expect(db.query(`insert into ${tabela} (${coluna}) values (${valor})`))
        .rejects.toMatchObject({code:"42501"});
    }
  }
});

test.each(["venda","perdida","em_negociacao","cotacao"])("recusa etapa inicial direta %s", async etapa => {
  await criar();
  await expect(db.query("insert into negociacoes (cliente_id,veiculo_id,etapa_id) select cliente_id,id,$1 from veiculos",
    [etapa])).rejects.toMatchObject({code:"42501"});
  expect(await totais()).toEqual({ c:1, v:1, n:1 });
});

test.each([admin,inativo])("bloqueia criação direta sem vendedor ativo %s", async id => {
  await entrar(id);
  await expect(db.query("insert into clientes (nome,celular,email) values ('Nome','11912345678','a@b.test')"))
    .rejects.toMatchObject({code:"42501"});
});

test("o banco exige novo_lead mesmo em carga pelo proprietário e impede etapa extra", async () => {
  await criar();
  await db.exec("reset role; insert into etapas_funil values ('extra','Extra',99,null)");
  try {
    await expect(db.query(`insert into negociacoes (cliente_id,veiculo_id,etapa_id)
      select cliente_id,id,'venda' from veiculos`)).rejects.toMatchObject({code:"23514"});
    await db.exec("set role authenticated");
    await expect(db.query("update negociacoes set etapa_id='extra'")).rejects.toMatchObject({code:"23514"});
    expect(await consultar()).toMatchObject([{etapa_id:"novo_lead"}]);
  } finally {
    await db.exec("reset role; delete from etapas_funil where id='extra'");
  }
});

test("FK composta impede vincular registros de outra carteira por inserção direta", async () => {
  await criar();
  const [n] = await consultar();
  await entrar(outro);
  await expect(db.query("insert into negociacoes (cliente_id,veiculo_id) values ($1,$2)",[n.cliente_id,n.veiculo_id]))
    .rejects.toMatchObject({code:"23503"});
  await expect(db.query(`insert into veiculos (cliente_id,placa,tipo,marca,modelo,ano_modelo,valor_fipe_centavos,uf)
    values ($1,'ABC1234','carro','Marca','Modelo',2020,100,'SP')`,[n.cliente_id]))
    .rejects.toMatchObject({code:"23503"});
});

const invalidos: [string,string,string][] = [
  ["clientes","nome","'12'"], ["clientes","nome","'A'"], ["clientes","nome","repeat('A',151)"],
  ["clientes","celular","'11812345678'"], ["clientes","email","'sem-arroba'"],
  ["clientes","email","E'a\\tb@example.test'"], ["clientes","email","repeat('x',250)||'@a.test'"],
  ["veiculos","placa","'ABC12'"], ["veiculos","marca","'---'"], ["veiculos","modelo","'...'"],
  ["veiculos","marca","repeat('A',101)"], ["veiculos","modelo","repeat('B',201)"],
  ["veiculos","ano_modelo","null"], ["veiculos","ano_modelo","1885"],
  ["veiculos","ano_modelo","extract(year from current_date)::int+2"],
  ["veiculos","uf","null"], ["veiculos","uf","'ZZ'"], ["veiculos","valor_fipe_centavos","-1"],
  ["veiculos","valor_fipe_centavos","9007199254740992"],
];
test.each(invalidos)("rejeita INSERT e UPDATE em %s.%s com %s", async (tabela,coluna,valor) => {
  await criar();
  const campos = tabela === "clientes" ? ["nome","celular","email"]
    : ["cliente_id","placa","tipo","marca","modelo","ano_modelo","valor_fipe_centavos","uf"];
  const valores = campos.map(c => c === coluna ? valor : c);
  await expect(db.query(`insert into ${tabela} (${campos}) select ${valores} from ${tabela}`))
    .rejects.toMatchObject({code:"23514"});
  await expect(db.query(`update ${tabela} set ${coluna}=${valor}`)).rejects.toMatchObject({code:"23514"});
  expect(await totais()).toEqual({ c:1, v:1, n:1 });
});

test("as novas validações também se aplicam à RPC invoker e preservam atomicidade", async () => {
  expect((await db.query("select prosecdef from pg_proc where oid='public.criar_negociacao(uuid,uuid,jsonb,jsonb)'::regprocedure"))
    .rows).toEqual([{prosecdef:false}]);
  await expect(criar(null,null,{...veiculo,marca:"---"})).rejects.toMatchObject({code:"23514"});
  expect(await totais()).toEqual({ c:0, v:0, n:0 });
});
