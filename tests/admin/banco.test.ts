import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

const db = new PGlite({extensions:{btree_gist}});
const admin = crypto.randomUUID(), vendedor = crypto.randomUUID();
const entrar = (id:string)=>db.query("select set_config('test.uid',$1,false)",[id]);
async function salvar(modulo:string,dados:object) {
  return (await db.query<{id:string}>("select salvar_configuracao($1,$2) id",[modulo,JSON.stringify(dados)])).rows[0].id;
}
const ler = async (sql:string)=>(await db.query(sql)).rows;
const faixa = {tabela_id:"t",categoria_id:"c",fipe_de_centavos:0,fipe_ate_centavos:10000,
  participacao_tipo:"percentual",participacao_bps:750,cobra_rastreador:true,
  mensalidades:[{plano_id:"p",valor_centavos:1234}]};
const composicao = {id:"p",regional_id:"r",atende:true,servicos:[{servico_id:"s",ordem:0,detalhe:"Detalhe"}],
  adicionais:[{adicional_id:"a",ordem:0,preco_centavos:250}]};

beforeAll(async()=>{
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; grant usage on schema auth to authenticated;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid',true)::uuid$$;
  `);
  for (const nome of ["001_schema_inicial","002_criar_negociacao","003_catalogo_emissao","004_administracao"]) {
    await db.exec(readFileSync("supabase/migrations/"+nome+".sql","utf8"));
  }
  await db.exec(`
    insert into regionais values ('r','Região'),('x','Outra');
    insert into regionais_ufs values ('SP','x');
    insert into bases values ('b','Base','interno');
    insert into auth.users values ('${admin}'),('${vendedor}');
    insert into perfis values ('${admin}','Gestor','administrador',null,true,null),
      ('${vendedor}','Vendas','vendedor','b',true,'+5511990000000');
    insert into etapas_funil values ('novo_lead','Novo',1,null);
    insert into categorias values ('c','Leves','carro',1);
    insert into listas_de_veiculos values ('l');
    insert into planos values ('p','Plano',null,'carro',0);
    insert into adicionais values ('a','Extra',100);
    insert into servicos values ('s','Serviço','Cobertura',null);
    insert into tabelas values ('t','Tabela','r','l','2020-01-01',null,990);
  `);
},60000);
beforeEach(async()=>{
  await db.exec("begin; set role authenticated");
  await entrar(admin);
  return async()=>{await db.exec("rollback");};
});
afterAll(async()=>{await db.close();});

test.each(["anon","service_role","authenticated"])("bloqueia %s sem administrador",async role=>{
  await entrar(vendedor);
  await db.exec("set role "+role);
  await expect(salvar("servicos",{nome:"Teste",tipo:"a"})).rejects.toMatchObject({code:"42501"});
});
test("perfil administrador inativo não recebe permissão da RPC",async()=>{
  await db.exec("update perfis set papel='administrador',ativo=false where papel='vendedor'");
  await entrar(vendedor);
  await expect(salvar("servicos",{nome:"Teste",tipo:"a"})).rejects.toMatchObject({code:"42501"});
});
test("rejeita uma UF desconhecida na RPC e reverte o nome",async()=>{
  await db.exec("savepoint antes");
  await expect(salvar("regionais",{id:"r",nome:"Inválida",ufs:["ZZ"]})).rejects.toMatchObject({code:"22023"});
  await db.exec("rollback to antes");
  expect(await ler("select nome from regionais where id='r'")).toEqual([{nome:"Região"}]);
});
test("impede esvaziar as mensalidades pela RPC",async()=>{
  await expect(salvar("faixas",{...faixa,mensalidades:[]})).rejects.toMatchObject({code:"22023"});
});
test("vendedor não promove seu próprio perfil pela tabela",async()=>{
  await entrar(vendedor);
  expect(await ler("update perfis set papel='administrador' where id=auth.uid() returning id")).toHaveLength(0);
  expect(await ler("select papel from perfis")).toEqual([{papel:"vendedor"}]);
});
test("administrador gerencia outro perfil e preserva a identidade",async()=>{
  await db.exec("update perfis set papel='administrador' where papel='vendedor'");
  await db.exec("update perfis set papel='vendedor',ativo=false where id<>auth.uid()");
  expect(await ler("select ativo from perfis where papel='vendedor'")).toEqual([{ativo:false}]);
  await expect(db.exec("update perfis set id=gen_random_uuid() where papel='vendedor'")).rejects.toMatchObject({code:"42501"});
});
test("transfere UF e atualiza cobertura da base",async()=>{
  await salvar("regionais",{id:"r",nome:"Nova",ufs:["SP","RJ"]});
  await salvar("bases",{id:"b",nome:"Loja",publico:"externo",regionais:["r","x"]});
  expect(await ler("select regional_id from regionais_ufs where uf='SP'")).toEqual([{regional_id:"r"}]);
  expect(await ler("select * from bases_regionais")).toHaveLength(2);
  expect(await ler("select publico from bases")).toEqual([{publico:"externo"}]);
});
test("reverte base e vínculos ao receber regional inexistente",async()=>{
  await db.exec("savepoint antes");
  await expect(salvar("bases",{id:"b",nome:"Outra",publico:"externo",regionais:["r","ausente"]})).rejects.toMatchObject({code:"23503"});
  await db.exec("rollback to antes");
  expect(await ler("select nome from bases")).toEqual([{nome:"Base"}]);
  expect(await ler("select * from bases_regionais")).toHaveLength(0);
});
test("cadastra, edita e preserva preço específico e outra regional",async()=>{
  const id = await salvar("servicos",{nome:"Novo",tipo:"Reserva"});
  await salvar("servicos",{id,nome:"Alterado",tipo:"Benefício"});
  expect(await ler("select tipo from servicos where nome='Alterado'")).toEqual([{tipo:"Benefício"}]);
  await salvar("adicionais",{nome:"Novo",preco_centavos:400});
  await salvar("planos",{id:"p",nome:"Novo",tipo_veiculo:"moto",ordem:2});
  await salvar("composicao",composicao);
  await salvar("composicao",{...composicao,regional_id:"x"});
  await salvar("adicionais",{id:"a",nome:"Extra",preco_centavos:999});
  await salvar("composicao",{...composicao,regional_id:"x",atende:false});
  expect(await ler("select regional_id,preco_centavos from planos_adicionais")).toEqual([{regional_id:"r",preco_centavos:250}]);
  expect(await ler("select detalhe from planos_servicos")).toEqual([{detalhe:"Detalhe"}]);
});
test("falha no último adicional restaura a composição anterior",async()=>{
  await salvar("composicao",composicao);
  await db.exec("savepoint antes");
  await expect(salvar("composicao",{...composicao,servicos:[],adicionais:[{...composicao.adicionais[0],adicional_id:"ausente"}]}))
    .rejects.toMatchObject({code:"23503"});
  await db.exec("rollback to antes");
  expect(await ler("select * from planos_servicos")).toHaveLength(1);
  expect(await ler("select * from planos_adicionais")).toHaveLength(1);
});
test("aceita vigências sobrepostas e rejeita faixas com extremo em comum",async()=>{
  const tabela = {nome:"Posterior",lista_id:"l",regional_id:"r",vigente_de:"2021-01-01",adesao_padrao_centavos:990};
  const id = await salvar("tabelas",tabela);
  await salvar("tabelas",{...tabela,id,vigente_ate:"2022-01-01"});
  await salvar("faixas",faixa);
  await expect(salvar("faixas",{...faixa,fipe_de_centavos:10000})).rejects.toMatchObject({code:"23P01"});
});
test("mensalidade inválida reverte faixa e preços",async()=>{
  const id = await salvar("faixas",faixa);
  await db.exec("savepoint antes");
  await expect(salvar("faixas",{...faixa,id,participacao_bps:200,mensalidades:[{plano_id:"inexistente",valor_centavos:1}]}))
    .rejects.toMatchObject({code:"23503"});
  await db.exec("rollback to antes");
  expect(await ler("select participacao_bps,valor_centavos from faixas join mensalidades on faixa_id=id"))
    .toEqual([{participacao_bps:750,valor_centavos:1234}]);
});
test("bloqueia a própria desativação mesmo com outro administrador",async()=>{
  await db.exec("update perfis set papel='administrador' where papel='vendedor'");
  await expect(db.exec("update perfis set ativo=false where id=auth.uid()")).rejects.toMatchObject({code:"42501"});
});
test("impede remover o último administrador mesmo em manutenção",async()=>{
  await entrar(vendedor);
  await db.exec("reset role");
  await expect(db.exec("update perfis set ativo=false where papel='administrador'")).rejects.toMatchObject({code:"42501"});
});
test("histórico e proposta sobrevivem a alterações de perfil e mensalidade",async()=>{
  const faixaId = await salvar("faixas",faixa);
  await entrar(vendedor);
  const veiculo = {tipo:"carro",placa:"ABC1D23",marca:"Exemplo",modelo:"Teste",ano_modelo:2020,uf:"SP",valor_fipe_centavos:5000};
  const cliente = {nome:"Teste",celular:"11912345678",email:"exemplo@example.test"};
  const n = (await db.query<{id:string}>("select criar_negociacao(null,null,$1,$2) id",[JSON.stringify(cliente),JSON.stringify(veiculo)])).rows[0];
  await db.exec("set role service_role");
  const resultado = {status:"ok",data:"2026-03-01",valida_ate:"2026-03-08",base:"b",regional:"r",nome_regional:"Região",
    tabela:"t",nome_tabela:"Tabela",categoria:"c",veiculo,faixa:[0,10000],participacao:{tipo:"percentual",bps:750},
    cobra_rastreador:true,adesao_original_centavos:990,adesao_final_centavos:990,planos:[{plano:"p",mensalidade_final_centavos:1234}]};
  await db.query("select * from emitir_cotacao($1,$2,$3)",[n.id,vendedor,JSON.stringify(resultado)]);
  await db.exec("set role authenticated");
  await entrar(admin);
  const sql = "select retrato,token from cotacoes join propostas on cotacao_id=id";
  const antes = await ler(sql);
  expect(antes).toHaveLength(1);
  await salvar("faixas",{...faixa,id:faixaId,mensalidades:[{plano_id:"p",valor_centavos:888}]});
  await db.exec("update perfis set nome='Novo nome',ativo=false where papel='vendedor'");
  expect(await ler(sql)).toEqual(antes);
});
