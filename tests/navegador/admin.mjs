// Next e serviços simulados escutam somente no loopback.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const id = randomUUID(), faixa = randomUUID(), novo = randomUUID();
const user = {id,email:"admin@example.test",role:"authenticated",aud:"authenticated",app_metadata:{},user_metadata:{}};
const perfil = {id,nome:"Gestor Exemplo",papel:"administrador",ativo:true,base_id:"b",base:{nome:"Loja"},whatsapp:"+5511912345678"};
const tabela = {id:"t",nome:"Tabela exemplo",regional_id:"r",lista_id:"l",vigente_de:"2025-01-01",vigente_ate:null,adesao_padrao_centavos:345};
const dados = {
  perfis:[perfil],regionais:[{id:"r",nome:"Regional teste",regionais_ufs:[{uf:"SP"}]}],
  bases:[{id:"b",nome:"Loja",publico:"externo",bases_regionais:[{regional_id:"r"}]}],
  servicos:[{id:"s",nome:"Serviço exemplo",tipo:"Benefício",descricao:"Descrição"}],
  adicionais:[{id:"a",nome:"Extra",preco_centavos:500}],
  planos:[{id:"p",nome:"Plano teste",tipo_veiculo:"carro",ordem:1,planos_regionais:[{regional_id:"r"}]},
    {id:"pm",nome:"Plano moto",tipo_veiculo:"moto",ordem:2,planos_regionais:[]}],
  planos_servicos:[{servico_id:"s",ordem:0,detalhe:"Incluso"}],
  planos_adicionais:[{adicional_id:"a",ordem:0,preco_centavos:450}],
  tabelas:[tabela,{...tabela,id:"antiga",nome:"Anterior",vigente_de:"2024-01-01"}],
  listas_de_veiculos:[{id:"l"}],categorias:[{id:"c",nome:"Categoria teste",tipo_veiculo:"carro"},
    {id:"cm",nome:"Motos",tipo_veiculo:"moto"}],
  faixas:[{id:faixa,tabela_id:"t",categoria_id:"c",fipe_de_centavos:0,fipe_ate_centavos:1200000,
    participacao_tipo:"percentual",participacao_bps:777,cobra_rastreador:true,mensalidades:[{plano_id:"p",valor_centavos:12345}]}],
  negociacoes:[],etapas_funil:[{id:"novo_lead",nome:"Novo lead",ordem:1,desfecho:null}],cotacoes:[],
};
const gravacoes = [];
const api = createServer(async(req,res)=>{
  const path = new URL(req.url,"http://localhost").pathname;
  function enviar(obj,status=200) {
    res.writeHead(status,{"content-type":"application/json"});
    res.end(JSON.stringify(obj));
  }
  if (path==="/auth/v1/token") {
    const b = x=>Buffer.from(JSON.stringify(x)).toString("base64url");
    const access_token = [b({alg:"HS256",typ:"JWT"}),b({sub:id,exp:Math.floor(Date.now()/1000)+3600,role:user.role}),b("local")].join(".");
    return enviar({user,access_token,refresh_token:"local",expires_in:3600,token_type:"bearer"});
  }
  if (path==="/auth/v1/user") return enviar(user);
  if (path==="/rest/v1/rpc/salvar_configuracao") {
    let texto="";
    for await (const parte of req) texto+=parte;
    const payload=JSON.parse(texto);
    gravacoes.push(payload);
    return enviar(payload.p_dados.id);
  }
  if (path==="/auth/v1/admin/users" && req.method==="POST") return enviar({...user,id:novo});
  if (path==="/rest/v1/perfis" && req.method==="POST") {
    let texto="";
    for await (const parte of req) texto+=parte;
    const campos=JSON.parse(texto);
    if (campos.id!==novo || "senha" in campos || "email" in campos) return enviar({},400);
    dados.perfis.push(campos);
    return enviar({id:novo});
  }
  if (path==="/rest/v1/perfis" && req.method==="PATCH") return enviar({id});
  if (path==="/rest/v1/perfis" && req.url.includes("id=eq.")) return enviar([perfil]);
  const tabela = path.split("/").at(-1);
  if (req.method==="GET" && Object.hasOwn(dados,tabela)) return enviar(dados[tabela]);
  return enviar({},404);
});
const ouvir = servidor=>new Promise((resolve,reject)=>{
  servidor.once("error",reject);
  servidor.listen(0,"127.0.0.1",()=>resolve("http://127.0.0.1:"+servidor.address().port));
});
let navegador;
async function executar(){
  const site = createServer();
  const base = await ouvir(site);
  Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:await ouvir(api),NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_local",
    SUPABASE_SECRET_KEY:"sb_secret_"+randomUUID(),NEXT_TELEMETRY_DISABLED:"1",APP_ORIGIN:base,NODE_ENV:"development"});
  const {default:next} = await import("next");
  const app = next({dev:true,dir:process.cwd(),hostname:"127.0.0.1",port:site.address().port});
  await app.prepare();
  site.on("request",app.getRequestHandler());
  navegador = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "msedge",headless:true});
  const page = await navegador.newPage();
  const falhas = [];
  page.on("response",r=>{if (r.status()>=500) falhas.push(r.status());});
  await page.route("**/*",r=>r.request().url().startsWith(base+"/") ? r.continue() : r.abort());
  page.setDefaultTimeout(15000);
  await page.goto(base+"/admin",{timeout:60000});
  await page.waitForURL(base+"/login");
  await page.fill("#email",user.email);
  await page.fill("#senha","simulado-local");
  await page.locator("form button:not([type=button])").click();
  await page.waitForURL(base+"/");
  await page.getByRole("link",{name:/Painel administrativo/}).click();
  await page.waitForSelector(".admin nav");
  assert.equal(await page.locator(".admin nav a").count(),7);
  const abrir = async params=>{
    await page.goto(base+"/admin?modulo="+params);
    await page.waitForSelector(".admin nav");
    for (const width of [320,360,1280]) {
      await page.setViewportSize({width,height:800});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),params.split("&")[0]+" "+width);
    }
  };
  for (const [modulo,chave] of Object.entries({regionais:"r",bases:"b",servicos:"s",adicionais:"a",planos:"p&regional=r",
    tabelas:"t&faixa="+faixa,usuarios:id})) {
    await abrir(modulo+"&id="+chave);
    const salvar = async form=>{
      await form.locator("button").click();
      await form.getByText("Dados salvos.").waitFor();
    };
    if (modulo==="usuarios") assert.equal(await page.locator("select[name=papel] option").count(),1);
    await salvar(page.locator("#editar form").first());
    if (modulo==="planos") {
      await salvar(page.locator("#composicao form"));
      assert.equal(gravacoes.at(-1).p_dados.adicionais[0].preco_centavos,450);
    }
    if (modulo==="tabelas") {
      const categoria = page.locator("#faixa select[name=categoria]");
      assert.equal(await page.locator('#faixa input[name="mensal:pm"]').count(),0);
      await categoria.selectOption("cm");
      await page.locator('#faixa input[name="mensal:pm"]').waitFor();
      assert.equal(await page.locator('#faixa input[name="mensal:p"]').count(),0);
      await categoria.selectOption("c");
      await page.locator('#faixa input[name="mensal:p"]').waitFor();
      const campo = page.locator("#faixa input[name=participacao]");
      await campo.fill("1,555");
      await page.locator("#faixa button").click();
      await page.locator("#faixa [role=alert]").waitFor();
      await campo.fill("7,55");
      await salvar(page.locator("#faixa form"));
      assert.equal(gravacoes.at(-1).p_dados.participacao_bps,755);
      assert.equal(gravacoes.at(-1).p_dados.mensalidades[0].valor_centavos,12345);
    }
    console.log("OK",modulo,"320/360/1280 e gravação simulada");
  }
  assert.deepEqual(gravacoes.map(g=>g.p_modulo),["regionais","bases","servicos","adicionais","planos","composicao","tabelas","faixas"]);
  await abrir("usuarios&novo=1");
  assert.equal(await page.locator("#editar form").getAttribute("method"),"post");
  assert.equal(await page.locator("[name=senha]").getAttribute("type"),"password");
  await page.fill("[name=nome]","Vendas local");
  await page.fill("[name=email]","vendas@example.test");
  await page.fill("[name=senha]","simulado-local");
  await page.selectOption("[name=base]","b");
  await page.fill("[name=whatsapp]","+5511991234567");
  await page.locator("#editar button").click();
  await page.waitForURL(base+"/admin?modulo=usuarios&id="+novo);
  await page.locator("#editar h2").filter({hasText:"Vendas local"}).waitFor();
  assert.equal(await page.locator("[name=senha]").count(),0);
  await abrir("tabelas&data=2025-01-01");
  assert.equal(await page.locator(".lista a").count(),1);
  perfil.papel="vendedor";
  await page.goto(base+"/admin");
  await page.waitForURL(base+"/");
  await page.locator(".boas-vindas").waitFor();
  assert.equal(await page.locator(".admin").count(),0);
  assert.deepEqual(falhas,[]);
  console.log("OK filtro de vigência, formulário de conta e bloqueio de vendedor");
}
executar().then(async()=>{await navegador.close();process.exit(0);}).catch(async erro=>{
  console.error(erro.name,erro.message.split("\n")[0].slice(0,100),erro.stack.split("\n").find(l=>l.includes("admin.mjs")));
  await navegador?.close();
  process.exit(1);
});
