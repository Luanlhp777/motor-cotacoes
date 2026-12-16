import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { setTimeout as pausa } from "node:timers/promises";
import { comPostgres } from "./postgres.mjs";

const carregar = createRequire(import.meta.url);
const { importarCatalogo } = carregar("../../scripts/catalogo/importar.ts");
const { calcularCotacao } = carregar("../../src/domain/cotacao/index.ts");
const documento = readFileSync("reference/dados.json","utf8");
const entrada = JSON.parse(documento).casos_de_conferencia.casos.find(c=>c.id==="P01").entrada;
const {tipo,marca,modelo,ano_modelo,uf,valor_fipe_centavos} = entrada;
const veiculo = {tipo,marca,modelo,ano_modelo,uf,valor_fipe_centavos,placa:"ABC1234"};
const v1 = randomUUID(), v2 = randomUUID(), admin = randomUUID();
const linha = async (db,sql,args)=>(await db.query(sql,args)).rows[0];
const falha = (promessa,code)=>assert.rejects(promessa,{code});
const preco = r=>r.planos.find(p=>p.plano==="principal").mensalidade_original_centavos;
const calcular = catalogo=>calcularCotacao({...entrada,...veiculo},catalogo);
const versao = async db=>(await linha(db,"select versao::text v from cotacao_privado.versao_catalogo")).v;
const ler = async db=>(await linha(db,"select catalogo_cotacao_versionado() leitura")).leitura;
const totais = db=>linha(db,`select (select count(*)::int from cotacoes) cotacoes,
  (select count(*)::int from propostas) propostas`);
const alterar = (db,delta)=>db.query(`update mensalidades m set valor_centavos=m.valor_centavos+$1
  from faixas f where m.faixa_id=f.id and f.tabela_id=$2 and f.categoria_id=$3
  and $4 between f.fipe_de_centavos and f.fipe_ate_centavos and m.plano_id='principal'`,
  [delta,base.tabela,base.categoria,valor_fipe_centavos]).then(r=>assert.equal(r.rowCount,1));
let base;

async function migrar(db,n) {
  const nome = readdirSync("supabase/migrations").find(f=>f.startsWith("00"+n+"_"));
  await db.query(readFileSync("supabase/migrations/"+nome,"utf8"));
}
async function entrar(db,id) {
  await db.query("set role authenticated");
  await db.query("select set_config('test.uid',$1,false)",[id]);
}
async function criar(db,id,dados=veiculo) {
  await entrar(db,id);
  const cliente = {nome:"Teste",celular:"11912345678",email:"teste@example.test"};
  const {negocio} = await linha(db,"select criar_negociacao(null,null,$1,$2) negocio",[cliente,dados]);
  return {negocio,id};
}
async function emitir(db,origem,resultado) {
  await db.query("set role service_role");
  return linha(db,"select cotacao_id from emitir_cotacao($1,$2,$3)",[origem.negocio,origem.id,resultado]);
}
const pedido = (leitura,resultado=calcular(leitura.catalogo))=>({
  ...resultado,pedido:randomUUID(),_versao_catalogo:leitura.versao_catalogo,
});

// A sessão livre observa a dependência real. O intervalo só limita o polling.
async function aguardarBloqueio(livre,esperando) {
  const fim = Date.now()+4000;
  while (Date.now()<fim) {
    const {bloqueado} = await linha(livre,"select pg_backend_pid()=any(pg_blocking_pids($1)) bloqueado",[esperando.processID]);
    if (bloqueado) return;
    await pausa(5);
  }
  throw new Error("Dependência entre sessões não observada");
}

async function testar(a,b) {
  await a.query(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; grant usage on schema auth to authenticated;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid',true)::uuid$$;`);
  for(let i=1;i<=6;i++) await migrar(a,i);
  const {casos} = await importarCatalogo(a,documento);
  assert.equal(casos.length,10);
  for (const id of [admin,v1,v2]) {
    await a.query("insert into auth.users values ($1)",[id]);
    await a.query("insert into perfis values ($1,'Teste',$2,$3,true,'+5511990000000')",
      [id,id===admin?"administrador":"vendedor",entrada.base]);
  }
  const outro = await criar(b,v2);
  const fora = await criar(a,v1,{...veiculo,marca:"Inexistente"});
  const origem = await criar(a,v1);
  await entrar(b,admin);
  const antigo = async db=>calcular((await linha(db,"select catalogo_cotacao() c")).c);
  base = await antigo(a);
  assert.equal(base.status,"ok");
  await falha(ler(a),"42883");
  await alterar(b,1);
  const legado = await emitir(a,origem,{...base,pedido:randomUUID()});
  const anterior = ()=>linha(a,"select md5(retrato::text) resumo, retrato->'planos' planos from cotacoes where id=$1",[legado.cotacao_id]);
  const congelado = await anterior();
  assert.equal(preco(congelado)+1,preco(await antigo(b)));
  console.log("OK 006: corrida original reproduzida com P01; aplicação nova sem RPC não emite");
  await a.query("reset role");
  await migrar(a,7);
  assert.equal(await versao(a),"1");
  await emitir(a,origem,{...await antigo(b),pedido:randomUUID()});
  const inicial = await ler(b);
  await emitir(a,origem,pedido(inicial));
  const antes = await totais(a);
  for(const valor of [null,0,1,false,{},[],"","01","-1","1.0","2","9223372036854775808"]) {
    await falha(emitir(a,origem,{...pedido(inicial),_versao_catalogo:valor}),"P3003");
  }
  assert.deepEqual(await totais(a),antes);
  await a.query("reset role");
  await migrar(a,8);
  await falha(emitir(a,origem,{...base,pedido:randomUUID()}),"P3003");
  await emitir(a,origem,pedido(inicial));
  assert.equal((await anterior()).resumo,congelado.resumo);
  console.log("OK 007: legado e novo; 008: somente novo; sem emissões parciais ou alteração histórica");

  // A instrução começa antes do COMMIT de B, mas só executa a função após o COMMIT.
  await entrar(a,v1);
  await b.query("begin; select pg_advisory_xact_lock(712)");
  const pendente = linha(a,"select catalogo_cotacao_versionado() leitura from pg_advisory_xact_lock(712)");
  await aguardarBloqueio(b,a);
  await alterar(b,1);
  await b.query("commit");
  const {leitura} = await pendente;
  assert.equal(leitura.versao_catalogo,inicial.versao_catalogo);
  assert.equal(preco(calcular(leitura.catalogo)),preco(calcular(inicial.catalogo)));
  const nova = await ler(b);
  assert.notEqual(nova.versao_catalogo,leitura.versao_catalogo);
  assert.equal(preco(calcular(nova.catalogo)),preco(calcular(leitura.catalogo))+1);
  const saldo = await totais(a);
  await falha(emitir(a,origem,pedido(leitura)),"P3003");
  const semPreco = calcularCotacao({...entrada,...veiculo,marca:"Inexistente"},leitura.catalogo);
  assert.equal(semPreco.status,"fora_da_tabela");
  await falha(emitir(a,fora,pedido(leitura,semPreco)),"P3003");
  await alterar(b,-1);
  await falha(emitir(a,origem,pedido(leitura)),"P3003");
  assert.deepEqual(await totais(a),saldo);
  console.log("OK snapshot único, versão antiga com/sem preço, preço restaurado e rollback integral");

  for (let i=0;i<3;i++) {
    const atual = await ler(b);
    await b.query("begin");
    await alterar(b,1);
    await falha(emitir(a,origem,pedido(atual)),"P3003");
    await b.query("rollback");
    assert.equal((await ler(b)).versao_catalogo,atual.versao_catalogo);
    await a.query("begin");
    await emitir(a,origem,pedido(atual));
    const mudanca = alterar(b,1);
    await aguardarBloqueio(a,b);
    await a.query("commit");
    await mudanca;
    await falha(emitir(a,origem,pedido(atual)),"P3003");
  }
  console.log("OK 3 ciclos: NOWAIT, rollback administrativo e administrador aguardando emissão");

  // Aqui a emissão espera em uma linha comercial ANTES de conferir o contador.
  for (const [tabela,id] of [["planos","principal"],["categorias",base.categoria],["bases",entrada.base]]) {
    const versaoLida = await ler(b);
    await b.query("begin");
    assert.equal((await b.query(`update ${tabela} set nome=nome where id=$1`,[id])).rowCount,1);
    const emissao = falha(emitir(a,origem,pedido(versaoLida)),"P3003");
    await aguardarBloqueio(b,a);
    await b.query("commit");
    await emissao;
  }
  console.log("OK esperas em plano, categoria e base; conferência final detectou cada alteração");

  const atual = await ler(b);
  const contagem = await totais(a);
  await Promise.all([a.query("begin"),b.query("begin")]);
  await emitir(a,origem,pedido(atual));
  await emitir(b,outro,pedido(atual));
  await Promise.all([a.query("commit"),b.query("commit")]);
  const repetido = pedido(atual);
  await a.query("begin");
  await emitir(a,origem,repetido);
  const duplicado = falha(emitir(b,origem,repetido),"23505");
  await aguardarBloqueio(a,b);
  await a.query("commit");
  await duplicado;
  assert.deepEqual(await totais(a),{cotacoes:contagem.cotacoes+3,propostas:contagem.propostas+3});
  assert.equal((await linha(a,"select count(*)::int n from cotacoes where retrato ? '_versao_catalogo'")).n,0);
  console.log("OK dois vendedores com bloqueios compartilhados; duplicidade concorrente sem segundo link");

  await entrar(b,admin);
  await entrar(a,v1);
  await a.query("begin isolation level repeatable read");
  const fixa = await ler(a);
  await alterar(b,1);
  await falha(emitir(a,origem,pedido(fixa)),"40001");
  await a.query("rollback");
  await entrar(a,admin);
  const anteriorAdmin = (await ler(a)).versao_catalogo;
  await a.query("begin");
  await alterar(a,1);
  const paralelo = b.query("update servicos set nome=nome where id=(select min(id) from servicos)");
  await aguardarBloqueio(a,b);
  await a.query("commit");
  assert.equal((await paralelo).rowCount,1);
  assert.equal(BigInt((await ler(b)).versao_catalogo),BigInt(anteriorAdmin)+2n);
  console.log("OK 40001 real e serialização de alterações administrativas sem perder incrementos");

  // Uma segunda gravação que não consegue avançar o contador é desfeita.
  const codigo = (await linha(b,"select min(id) id from servicos")).id;
  const nomeServico = async()=> (await linha(b,"select nome from servicos where id=$1",[codigo])).nome;
  const nomeAntes = await nomeServico();
  await a.query("begin");
  await alterar(a,1);
  await falha(b.query("select salvar_configuracao('servicos',$1)",
    [{id:codigo,nome:"Alteração temporária",tipo:"Teste"}]),"55P03");
  await a.query("rollback");
  assert.equal(await nomeServico(),nomeAntes);
  console.log("OK contenção administrativa limitada, 55P03 com rollback");

  await a.query("reset role");
  const controle = await a.query(readFileSync("supabase/diagnosticos/007_versionamento_catalogo.sql","utf8"));
  assert.equal(controle[1].rows[0].exige_versao,true);
  assert.equal(controle[2].rowCount,0);
  const ativas = await totais(a);
  await a.query("begin; delete from cotacao_privado.versao_catalogo");
  await falha(emitir(a,origem,pedido(await ler(b))),"P3003");
  await a.query("rollback");
  assert.deepEqual(await totais(a),ativas);
  console.log("OK diagnóstico dos 68 gatilhos e falha segura sem controle");
  await a.query(readFileSync("supabase/reversoes/008_compatibilidade.sql","utf8"));
  await emitir(a,origem,{...await antigo(b),pedido:randomUUID()});
  await falha(emitir(a,origem,pedido(fixa)),"P3003");
  await a.query("reset role");
  await migrar(a,8);
  await falha(emitir(a,origem,{...base,pedido:randomUUID()}),"P3003");
  assert.equal((await anterior()).resumo,congelado.resumo);
  console.log("OK reversão controlada, reativação e histórico preservado");
}

await comPostgres(testar).catch(erro=>{
  // Nunca registrar catálogos, dados de conexão ou resultados das RPCs.
  console.error("Falha no ensaio",erro.code ?? erro.name,erro.stack?.split("\n").find(l=>l.includes("concorrencia/")));
  process.exitCode=1;
});
