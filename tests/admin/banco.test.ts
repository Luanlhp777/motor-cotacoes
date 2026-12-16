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

async function prepararAte005(banco:PGlite) {
  await banco.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; grant usage on schema auth to authenticated;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid',true)::uuid$$;
  `);
  for (const nome of ["001_schema_inicial","002_criar_negociacao","003_catalogo_emissao","004_administracao",
    "005_integridade_comercial"]) {
    await banco.exec(readFileSync("supabase/migrations/"+nome+".sql","utf8"));
  }
  await banco.exec(`
    insert into regionais values ('r','Região'),('x','Outra');
    insert into regionais_ufs values ('SP','x');
    insert into bases values ('b','Base','interno');
    insert into auth.users values ('${admin}'),('${vendedor}');
    insert into perfis values ('${admin}','Gestor','administrador',null,true,null),
      ('${vendedor}','Vendas','vendedor','b',true,'+5511990000000');
    insert into etapas_funil values ('novo_lead','Novo',1,null);
    insert into categorias values ('c','Leves','carro',1);
    insert into categorias values ('cm','Motos','moto',2);
    insert into planos values ('pm','Moto',null,'moto',2);
    insert into listas_de_veiculos values ('l');
    insert into planos values ('p','Plano',null,'carro',0);
    insert into adicionais values ('a','Extra',100);
    insert into servicos values ('s','Serviço','Cobertura',null);
    insert into tabelas values ('t','Tabela','r','l','2020-01-01',null,990);
  `);
}
const migracao006 = readFileSync("supabase/migrations/006_datas_e_planos.sql","utf8");
beforeAll(async()=>{
  await prepararAte005(db);
  await db.exec(migracao006);
  await db.exec(readFileSync("supabase/migrations/007_versionamento_catalogo.sql","utf8"));
  await db.exec(readFileSync("supabase/migrations/008_exigir_versao_catalogo.sql","utf8"));
},60000);
beforeEach(async()=>{
  await db.exec("begin; set role authenticated");
  await entrar(admin);
  return async()=>{await db.exec("rollback");};
});
afterAll(async()=>{await db.close();});

const revisao = async()=>BigInt((await db.query<{v:string}>(
  "select cotacao_privado.ler_versao_catalogo() v")).rows[0].v);

test("RPC administrativa, cascata e rollback alteram a versão junto com os dados",async()=>{
  const inicio = await revisao();
  await salvar("composicao",composicao);
  const publicada = await revisao();
  expect(publicada).toBeGreaterThan(inicio);
  await db.exec("savepoint antes; delete from planos_regionais where plano_id='p'");
  expect(await revisao()).toBeGreaterThan(publicada);
  expect(await ler("select * from planos_servicos")).toEqual([]);
  await db.exec("rollback to antes");
  expect(await revisao()).toBe(publicada);
  expect(await ler("select * from planos_servicos")).toHaveLength(1);
  await db.exec("savepoint falha");
  await expect(salvar("composicao",{...composicao,adicionais:[{adicional_id:"ausente",ordem:1,preco_centavos:0}]}))
    .rejects.toMatchObject({code:"23503"});
  await db.exec("rollback to falha");
  expect(await revisao()).toBe(publicada);
});

test("atualização em lote incrementa uma vez e UPDATE sem linhas sob RLS não invalida",async()=>{
  const inicio = await revisao();
  await db.exec("update regionais set nome=nome");
  expect(await revisao()).toBe(inicio+BigInt(1));
  await entrar(vendedor);
  expect((await db.query("update regionais set nome='Outro'")).affectedRows).toBe(0);
  expect(await revisao()).toBe(inicio+BigInt(1));
});

test.each(["anon","authenticated","service_role"])("controle privado sem acesso direto para %s",async papel=>{
  await db.exec("set role "+papel);
  for (const sql of ["select * from cotacao_privado.versao_catalogo",
    "update cotacao_privado.versao_catalogo set obrigatoria=false","delete from cotacao_privado.versao_catalogo",
    "select cotacao_privado.avancar_catalogo()"]) {
    await db.exec("savepoint acesso");
    await expect(db.query(sql)).rejects.toMatchObject({code:"42501"});
    await db.exec("rollback to acesso");
  }
});

test("controle ausente impede leitura versionada e alteração do catálogo",async()=>{
  await db.exec("reset role; delete from cotacao_privado.versao_catalogo; set role authenticated");
  expect(await ler("select catalogo_cotacao_versionado() c")).toEqual([{c:null}]);
  await expect(db.query("update regionais set nome='Outro'")).rejects.toMatchObject({code:"P3003"});
});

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
test("RPC rejeita mensalidade incompatível e desfaz a faixa",async()=>{
  await db.exec("savepoint tentativa");
  await expect(salvar("faixas",{...faixa,mensalidades:[{plano_id:"pm",valor_centavos:0}]}))
    .rejects.toMatchObject({code:"P3002"});
  await db.exec("rollback to tentativa");
  expect(await ler("select id from faixas")).toEqual([]);
});

test.each([
  "update categorias set tipo_veiculo='moto' where id='c'",
  "update planos set tipo_veiculo='moto' where id='p'",
  "update mensalidades set plano_id='pm'",
  "update faixas set categoria_id='cm'; set constraints all immediate",
])("bloqueia mudança direta incompatível em %s",async sql=>{
  await salvar("faixas",faixa);
  await expect(db.exec(sql)).rejects.toMatchObject({code:"P3002"});
});

test("RPC aceita troca conjunta de categoria e plano e protege o novo vínculo",async()=>{
  const id = await salvar("faixas",faixa);
  await salvar("faixas",{...faixa,id,categoria_id:"cm",mensalidades:[{plano_id:"pm",valor_centavos:123}]});
  await db.exec("set constraints all immediate");
  expect(await ler("select categoria_id,plano_id from faixas join mensalidades on faixa_id=id"))
    .toEqual([{categoria_id:"cm",plano_id:"pm"}]);
  await expect(salvar("planos",{id:"pm",nome:"Moto",tipo_veiculo:"carro",ordem:1}))
    .rejects.toMatchObject({code:"P3002"});
});

test("CHECK temporal permanece NOT VALID sem relógio e o gatilho é privado e invoker",async()=>{
  await db.exec("reset role");
  expect(await ler(`select convalidated, pg_get_constraintdef(oid) not like '%clock_timestamp%' as sem_relogio
    from pg_constraint where conrelid='public.cotacoes'::regclass and conname='cotacoes_data_comercial'`))
    .toEqual([{convalidated:false,sem_relogio:true}]);
  expect(await ler(`select prosecdef, proconfig, has_function_privilege('anon',oid,'execute') as anon,
    has_function_privilege('authenticated',oid,'execute') as autenticado,
    has_function_privilege('service_role',oid,'execute') as servico
    from pg_proc where oid='cotacao_privado.conferir_data_cotacao()'::regprocedure`))
    .toEqual([{prosecdef:false,proconfig:['search_path=""'],anon:false,autenticado:false,servico:false}]);
});

test.each(["ok","fora_da_tabela"])("gatilho e CHECK temporais independentes para %s",async status=>{
  await entrar(vendedor);
  const veiculo = {tipo:"carro",placa:"ABC1234",marca:"Teste",modelo:"Teste",ano_modelo:2020,uf:"SP",valor_fipe_centavos:500};
  const {rows:[n]} = await db.query<{id:string}>("select criar_negociacao(null,null,$1,$2) id",[
    JSON.stringify({nome:"Cliente",celular:"11912345678",email:"a@example.test"}),JSON.stringify(veiculo)]);
  const retrato = {status,veiculo,base:"b",regional:"r",nome_regional:"R",tabela:"t",nome_tabela:"T",categoria:"c",
    ...(status==="ok" ? {planos:[{plano:"p",mensalidade_final_centavos:100}],faixa:[0,10000],
      participacao:{tipo:"fixa",valor_centavos:10},cobra_rastreador:false,adesao_original_centavos:0,adesao_final_centavos:0}
      : {planos:[],motivo:"sem_faixa",teto_centavos:null,cobre_desde:null})};
  // Só o proprietário do banco descartável pode fornecer explicitamente emitida_em.
  await db.exec("reset role; set local time zone 'Pacific/Kiritimati'");
  const inserir = (dia:string,instante:string)=>db.query(`
    insert into cotacoes(negociacao_id,vendedor_id,status,retrato,data,emitida_em)
    values ($1,$2,$3,$4::jsonb || jsonb_build_object('data',$5::date,'valida_ate',$5::date+7),$5::date,$6)
    returning valida_ate::text`,[n.id,vendedor,status,JSON.stringify(retrato),dia,instante]);
  // A data futura é coerente com a emissão simulada. Só o gatilho pode rejeitá-la.
  await db.exec("savepoint futuro");
  await expect(inserir("9998-01-01","9998-01-01T12:00:00Z")).rejects.toMatchObject({
    code:"23514",message:"A data da cotação não pode ser futura."});
  await db.exec("rollback to futuro");
  // A mesma data histórica passa na virada do dia em Brasília, mas não um instante antes.
  await expect(inserir("2024-02-29","2024-02-29T02:59:59.999Z")).rejects.toMatchObject({
    code:"23514",constraint:"cotacoes_data_comercial"});
  await db.exec("rollback to futuro");
  expect((await inserir("2024-02-29","2024-02-29T03:00:00Z")).rows).toEqual([{valida_ate:"2024-03-07"}]);
});

test("histórico e proposta sobrevivem a alterações de perfil e mensalidade",async()=>{
  const faixaId = await salvar("faixas",faixa);
  const versao = String(await revisao());
  await entrar(vendedor);
  const veiculo = {tipo:"carro",placa:"ABC1D23",marca:"Exemplo",modelo:"Teste",ano_modelo:2020,uf:"SP",valor_fipe_centavos:5000};
  const cliente = {nome:"Teste",celular:"11912345678",email:"exemplo@example.test"};
  const n = (await db.query<{id:string}>("select criar_negociacao(null,null,$1,$2) id",[JSON.stringify(cliente),JSON.stringify(veiculo)])).rows[0];
  await db.exec("set role service_role");
  const resultado = {status:"ok",data:"2026-03-01",valida_ate:"2026-03-08",base:"b",regional:"r",nome_regional:"Região",
    tabela:"t",nome_tabela:"Tabela",categoria:"c",veiculo,faixa:[0,10000],participacao:{tipo:"percentual",bps:750},
    cobra_rastreador:true,adesao_original_centavos:990,adesao_final_centavos:990,planos:[{plano:"p",mensalidade_final_centavos:1234}]};
  const emitir = (dados:object)=>db.query("select * from emitir_cotacao($1,$2,$3)",
    [n.id,vendedor,JSON.stringify({...dados,_versao_catalogo:versao})]);
  for (const alteracao of [{categoria:"cm"},{planos:[{plano:"pm"}]},{planos:[{plano:"ausente"}]}]) {
    await db.exec("savepoint incompatibilidade");
    await expect(emitir({...resultado,...alteracao})).rejects.toMatchObject({code:"P3002"});
    await db.exec("rollback to incompatibilidade");
  }
  await db.exec("set local time zone 'Pacific/Kiritimati'");
  const {rows:[hoje,amanha]} = await db.query<{data:string;valida_ate:string}>(`
    select (d+i)::text as data, (d+i+7)::text as valida_ate
    from (select (now() at time zone 'America/Sao_Paulo')::date as d) base,
    generate_series(0,1) i order by i`);
  await db.exec("savepoint futuro");
  await expect(emitir({...resultado,...amanha})).rejects.toMatchObject({code:"23514"});
  await db.exec("rollback to futuro");
  expect(await ler("select id from cotacoes")).toEqual([]);
  expect(await ler("select cotacao_id from propostas")).toEqual([]);
  await db.exec("savepoint atual");
  await emitir({...resultado,...hoje});
  await db.exec("rollback to atual");
  await emitir(resultado);
  await db.exec("set role authenticated");
  await entrar(admin);
  expect(String(await revisao())).toBe(versao);
  const sql = "select retrato,token from cotacoes join propostas on cotacao_id=id";
  const antes = await ler(sql);
  expect(antes).toHaveLength(1);
  await salvar("faixas",{...faixa,id:faixaId,mensalidades:[{plano_id:"p",valor_centavos:888}]});
  await db.exec("update perfis set nome='Novo nome',ativo=false where papel='vendedor'");
  expect(await ler(sql)).toEqual(antes);
});

test("diagnóstico identifica o legado e a 006 preserva cotação, proposta e mensalidade",async()=>{
  const legado = new PGlite({extensions:{btree_gist}});
  try {
    await prepararAte005(legado);
    await legado.query("select set_config('test.uid',$1,false)",[admin]);
    await legado.query("select salvar_configuracao('faixas',$1)",[
      JSON.stringify({...faixa,mensalidades:[{plano_id:"pm",valor_centavos:100}]})]);
    await legado.query("select set_config('test.uid',$1,false)",[vendedor]);
    const veiculo = {tipo:"carro",placa:"ABC1234",marca:"Teste",modelo:"Teste",ano_modelo:2020,uf:"SP",valor_fipe_centavos:500};
    const {rows:[n]} = await legado.query<{id:string}>("select criar_negociacao(null,null,$1,$2) id",[
      JSON.stringify({nome:"Cliente",celular:"11912345678",email:"a@example.test"}),JSON.stringify(veiculo)]);
    const resultado = {status:"ok",data:"9998-01-01",valida_ate:"9998-01-08",base:"b",veiculo,
      regional:"r",nome_regional:"R",tabela:"t",nome_tabela:"T",categoria:"c",faixa:[0,10000],
      participacao:{tipo:"fixa",valor_centavos:10},cobra_rastreador:false,
      adesao_original_centavos:0,adesao_final_centavos:0,planos:[{plano:"pm",mensalidade_final_centavos:100}]};
    await legado.query("select * from emitir_cotacao($1,$2,$3)",[n.id,vendedor,JSON.stringify(resultado)]);
    const historico = `select md5(row(q,p,m)::text) as resumo from cotacoes q
      join propostas p on p.cotacao_id=q.id cross join mensalidades m`;
    const antes = (await legado.query(historico)).rows;
    expect(antes).toHaveLength(1);
    const contagens = await legado.exec(readFileSync("supabase/diagnosticos/006_datas_e_planos.sql","utf8"));
    expect(contagens[1].rows).toMatchObject([{futuras_na_emissao:1,propostas_inconsistentes:1}]);
    expect(contagens[2].rows).toMatchObject([{mensalidades_incompativeis:1}]);
    expect(contagens[3].rows).toMatchObject([{faixas_sem_plano_disponivel:1}]);
    await legado.exec(migracao006);
    expect((await legado.query(historico)).rows).toEqual(antes);
  } finally {
    await legado.close();
  }
},60000);
