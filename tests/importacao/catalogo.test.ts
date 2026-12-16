import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { afterEach, beforeEach, expect, test } from "vitest";
import { FalhaCarga, importarCatalogo } from "../../scripts/catalogo/importar";
import type { Documento } from "../../scripts/catalogo/linhas";
import { carregarCatalogo } from "../../src/infra/catalogo/postgres";

const texto = readFileSync("reference/dados.json", "utf8");
const migrations = ["001_schema_inicial","002_criar_negociacao","003_catalogo_emissao","004_administracao",
  "005_integridade_comercial","006_datas_e_planos","007_versionamento_catalogo","008_exigir_versao_catalogo"]
  .map(nome=>readFileSync("supabase/migrations/"+nome+".sql","utf8"));
let db: PGlite;
const limite = 60000;

beforeEach(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
  `);
  for (const migration of migrations) await db.exec(migration);
}, limite);

afterEach(async () => { await db.close(); }, limite);

// Nunca incluir no relatório de teste os parâmetros do driver ou o conteúdo do catálogo.
async function executar(origem = texto) {
  try {
    return await importarCatalogo(db, origem);
  } catch (e) {
    if (e instanceof FalhaCarga) throw e;
    const codigo = e instanceof Error && "code" in e ? e.code : "desconhecido";
    throw new Error("Falha SQL " + codigo);
  }
}

async function conferirRollback() {
  expect((await db.query("select versao::text from cotacao_privado.versao_catalogo")).rows).toEqual([{versao:"1"}]);
  const { rows } = await db.query<{ tabela: string }>(`
    select tablename as tabela from pg_tables where schemaname = 'public'`);
  for (const { tabela } of rows) {
    expect((await db.query(`select 1 from public."${tabela}" limit 1`)).rows.length).toBe(0);
  }
  expect((await db.query("select 1 from cotacao_privado.importacoes")).rows.length).toBe(0);
}

test("confirma a carga integral, preserva o documento e rejeita duplicidade", async () => {
  const { contagens, casos } = await executar();
  expect((await db.query("select versao > 1 as avancou from cotacao_privado.versao_catalogo")).rows)
    .toEqual([{avancou:true}]);
  console.table(contagens);
  console.log("Conferência relacional", casos.join(", "));
  expect(casos.length).toBe(10);
  expect(contagens.length).toBe(19);
  const original = await db.query<{ documento: Documento }>("select documento from cotacao_privado.importacoes");
  expect(isDeepStrictEqual(original.rows[0].documento, JSON.parse(texto))).toBe(true);
  const antes = await carregarCatalogo(db);
  const marcas = Object.values(antes.listas_de_veiculos).flatMap(lista => Object.values(lista).flat());
  expect(marcas.flatMap(m => m.versoes).length).toBe(14209);
  expect(marcas.flatMap(m => m.familias).length).toBe(1883);
  for (const tabela of ["perfis", "clientes", "veiculos", "negociacoes", "cotacoes", "propostas"]) {
    expect((await db.query(`select 1 from public.${tabela} limit 1`)).rows.length).toBe(0);
  }
  await expect(executar()).rejects.toThrow("Versão já importada");
  expect(isDeepStrictEqual(antes, await carregarCatalogo(db))).toBe(true);
  expect((await db.query("select 1 from cotacao_privado.importacoes")).rows.length).toBe(1);
  const funil = await db.query<{ nome: string }>("select nome from public.etapas_funil order by ordem");
  expect(funil.rows.map(e => e.nome)).toEqual(["Novo lead", "Cotação", "Em negociação", "Venda", "Perdida"]);
  await db.exec("set role service_role");
  expect(isDeepStrictEqual(antes, await carregarCatalogo(db))).toBe(true);
}, limite);

test("divergência no último caso desfaz inclusive a cópia privada e o funil", async () => {
  const d: Documento = JSON.parse(texto);
  const caso = d.casos_de_conferencia.casos.find(c => c.id === "P10")!;
  caso.esperado.valida_ate = "1900-01-01";
  await expect(executar(JSON.stringify(d))).rejects.toThrow("Divergência no caso P10");
  await conferirRollback();
}, limite);

test("referência inválida na última tabela de preços desfaz a carga", async () => {
  const d: Documento = JSON.parse(texto);
  d.tabelas.at(-1)!.faixas.at(-1)!.mensalidades.inexistente = 10;
  await expect(executar(JSON.stringify(d))).rejects.toThrow("23503");
  await conferirRollback();
}, limite);

test("alteração silenciosa fora dos casos também impede o commit", async () => {
  await db.exec(`
    create function alterar_servico() returns trigger language plpgsql as $$
    begin new.nome := 'Alterado'; return new; end $$;
    create trigger alterar before insert on public.servicos for each row execute function alterar_servico();
  `);
  await expect(executar()).rejects.toThrow("Catálogo reconstruído divergente");
  await conferirRollback();
}, limite);

test("rejeita service_role e preserva registros de uma base já populada", async () => {
  await db.exec("set role service_role");
  await expect(executar()).rejects.toThrow("42501");
  await db.exec("reset role");
  await conferirRollback();
  await db.exec("insert into public.regionais values ('local', 'Existente')");
  await expect(executar()).rejects.toThrow("já populado");
  expect((await db.query("select 1 from public.regionais where id = 'local'")).rows.length).toBe(1);
  expect((await db.query("select 1 from cotacao_privado.importacoes")).rows.length).toBe(0);
}, limite);

test("rejeita centavos fracionários e ausência de caso obrigatório", async () => {
  const d: Documento = JSON.parse(texto);
  d.casos_de_conferencia.casos.pop();
  await expect(executar(JSON.stringify(d))).rejects.toThrow("P01 a P10");
  d.adicionais[0].preco_centavos = 0.5;
  await expect(executar(JSON.stringify(d))).rejects.toThrow("fracionário");
  await conferirRollback();
}, limite);

test("reconstrói conflitos direcionais, preços zero e detalhes na ordem da composição", async () => {
  const d: Documento = JSON.parse(texto);
  const [a, b] = d.adicionais;
  a.conflita_com.push(b.id);
  a.preco_centavos = 0;
  await executar(JSON.stringify(d));
  const lido = await carregarCatalogo(db);
  expect(lido.adicionais.find(x => x.id === a.id)?.conflita_com.includes(b.id)).toBe(true);
  expect(lido.adicionais.find(x => x.id === a.id)?.preco_centavos).toBe(0);
  expect(isDeepStrictEqual(lido.planos.find(p => p.id === d.planos[0].id)?.composicao,
    d.planos[0].composicao)).toBe(true);
}, limite);
