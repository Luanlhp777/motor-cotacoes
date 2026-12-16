// Executar com npm run test:proposta em um terminal sem outro next dev no projeto.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const token = randomUUID();
const vendedor = randomUUID();
const id = randomUUID();
const dia = dias => new Date(Date.now() + dias*86400000).toLocaleDateString("sv-SE",{ timeZone:"America/Sao_Paulo" });
const plano = {
  plano:"interno-plano", selecionado:false, nome:"Urbano", adesao_final_centavos:12500,
  mensalidade_final_centavos:19890, adesao_original_centavos:15900, mensalidade_original_centavos:22100,
  adicionais_centavos:0, cupom_pct:10, adicionais:[], qtd_servicos:7,
  servicos:["Colisão", "Proteção contra roubo e furto", "Assistência 24 horas", "Reboque — até 250 km",
    "Proteção a terceiros", "Chaveiro", "Auxílio em caso de pane"],
};
const planos = [plano, { ...plano, plano:"interno-plano-2", nome:"Integral", selecionado:true, mensalidade_final_centavos:26890,
  adicionais_centavos:3000, adicionais:[{id:"interno-extra",nome:"Vidros",marcado:true,preco_centavos:3000},
    {id:"interno-extra2",nome:"Extra oculto",marcado:false,preco_centavos:1500}]}];
const c = { status:"ok",estado:"ok",validade:dia(7),valida_ate:dia(7),data:dia(0),numero:45,emitida_em:new Date().toISOString(),
  cliente:"Renata Exemplo", vendedor:"Daniel Teste", whatsapp:"+5511990000000",
  marca:"Aurora",modelo:"Horizonte Touring 1.6 Automático",ano:2022,uf:"SP",
  fipe:7820000,participacao:320000,bps:null,rastreador:false,planos,
  email:"privado@example.test",celular:"telefone-privado",identificador:"interno-secreto",
};
const retrato = { ...c,cotado_por:vendedor,emitida_em:new Date().toISOString(),nome_base:"Base",
  cliente:{nome:c.cliente},vendedor:{nome:c.vendedor,whatsapp:c.whatsapp}, nome_regional:"Região",nome_tabela:"Tabela",
  veiculo:{tipo:"carro",placa:"ABC1D23",marca:c.marca,modelo:c.modelo,valor_fipe_centavos:c.fipe,uf:c.uf},
  participacao:{tipo:"fixa",valor_centavos:c.participacao}, faixa:[0,8000000],adesao_final_centavos:12500,
};
let revogada = false;
let expirada = false;
let fora = false;
const chamadas = [];
const simulado = createServer((req,res) => {
  const {pathname,searchParams:q} = new URL(req.url,"http://localhost");
  chamadas.push(pathname);
  const enviar = (dados, status=200) => {
    res.writeHead(status,{"content-type":"application/json"});
    res.end(JSON.stringify(dados));
  };
  if (pathname === "/rest/v1/propostas") {
    if (q.has("token")) {
      if (q.get("token") !== "eq."+token) return enviar([]);
      const validade = expirada ? dia(-1) : c.validade;
      return enviar([{status:"ok", revogada_em:revogada ? dia(0) : null,
        cotacao:{...c, validade, valida_ate:validade}}]);
    }
    if (q.get("cotacao_id") !== "eq."+id || q.get("vendedor_id") !== "eq."+vendedor) return enviar([]);
    return enviar(revogada ? [] : [{status:"ok",revogada_em:null,token}]);
  }
  const user = {id:vendedor,email:"vendedor@example.test",role:"authenticated",aud:"authenticated",app_metadata:{},user_metadata:{}};
  if (pathname === "/auth/v1/token") {
    const b = o => Buffer.from(JSON.stringify(o)).toString("base64url");
    const access_token = [b({alg:"HS256",typ:"JWT"}),b({sub:vendedor,exp:Math.floor(Date.now()/1000)+3600,role:"authenticated"}),b("local")].join(".");
    return enviar({access_token,refresh_token:"simulado",expires_in:3600,token_type:"bearer",user});
  }
  if (pathname === "/auth/v1/user") return enviar(user);
  if (pathname === "/rest/v1/perfis") return enviar([{id:vendedor,nome:c.vendedor,whatsapp:c.whatsapp,
    ativo:true,papel:"vendedor",base_id:"local",base:{nome:"Base"}}]);
  if (pathname === "/rest/v1/negociacoes") return enviar([]);
  if (pathname === "/rest/v1/etapas_funil") return enviar([{id:"novo_lead",nome:"Novo lead",ordem:1}]);
  if (pathname === "/rest/v1/cotacoes") return enviar([{negociacao_id:id,
    retrato:fora ? {...retrato,status:"fora_da_tabela",planos:[],motivo:"sem_faixa"} : retrato}]);
  return enviar({},404);
});

const ouvir = servidor => new Promise((resolve,reject) => {
  servidor.once("error",reject);
  servidor.listen(0,"127.0.0.1",()=>resolve("http://127.0.0.1:"+servidor.address().port));
});

let navegador;
async function executar() {
  const site = createServer();
  const base = await ouvir(site);
  Object.assign(process.env,{
    NEXT_PUBLIC_SUPABASE_URL:await ouvir(simulado), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_local",
    SUPABASE_SECRET_KEY:"sb_secret_"+randomUUID(), NEXT_TELEMETRY_DISABLED:"1", APP_ORIGIN:base, NODE_ENV:"development",
  });
  const {default:next} = await import("next");
  const app = next({dev:true, dir:process.cwd(),hostname:"127.0.0.1",port:site.address().port});
  await app.prepare();
  site.on("request",app.getRequestHandler());
  navegador = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "msedge",headless:true});
  const page = await navegador.newPage();
  await page.route("**/*",r=>r.request().url().startsWith(base+"/") ? r.continue() : r.abort());
  const publica = base+"/proposta/"+token;
  const privada = base+"/cotacoes/"+id;
  const resposta = await page.goto(publica,{timeout:60000});
  assert.equal(resposta.status(),200);
  assert.match(resposta.headers()["cache-control"],/no-store/);
  assert.equal(resposta.headers()["referrer-policy"],"no-referrer");
  assert.match(resposta.headers()["x-robots-tag"],/noindex/);
  await page.locator(".proposta-publica").waitFor();
  assert.deepEqual(chamadas,["/rest/v1/propostas"]);
  const html = await resposta.text();
  for (const proibido of [vendedor,id,"interno-plano","interno-secreto","interno-extra","Extra oculto",
    "telefone-privado","privado@example.test","sb_secret_","listas_de_veiculos"]) {
    assert(!html.includes(proibido),"Informação indevida no HTML público");
  }
  const falar = page.locator("footer a");
  assert.equal(await falar.getAttribute("rel"),"noopener noreferrer");
  const destino = new URL(await falar.getAttribute("href"));
  assert.equal(destino.origin,"https://wa.me");
  assert.equal(destino.pathname,"/5511990000000");
  assert(!destino.search.includes(token));
  assert.match(await page.locator("[data-escolhido=true]").innerText(),/268,90/);
  await page.locator("summary").first().click();
  await page.getByText("Auxílio em caso de pane").first().waitFor();
  for (const width of [320,360,1280]) {
    await page.setViewportSize({width,height:840});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
    const [a,b] = await page.locator("article").evaluateAll(itens=>itens.map(el=>el.getBoundingClientRect().toJSON()));
    assert(width === 1280 ? b.left >= a.right : b.top >= a.bottom);
    if (process.env.PROPOSTA_CAPTURAS) await page.screenshot({path:process.env.PROPOSTA_CAPTURAS+"/proposta-"+width+".png",fullPage:true});
    console.log("OK largura",width);
  }
  for (const tipo of ["invalido","ausente","revogada","expirada"]) {
    revogada = tipo === "revogada";
    expirada = tipo === "expirada";
    const url = tipo === "invalido" ? base+"/proposta/x" : tipo === "ausente" ? base+"/proposta/"+randomUUID() : publica;
    const r = await page.goto(url);
    assert.equal(r.status(),404);
    await page.getByText("Proposta indisponível").waitFor();
    assert(!(await r.text()).includes(c.cliente));
    assert.match(r.headers()["cache-control"],/no-store/);
    assert.equal(r.headers()["referrer-policy"],"no-referrer");
    console.log("OK resposta segura",tipo,r.status());
  }
  expirada = false;
  await page.goto(privada);
  await page.waitForURL(base+"/login");
  await page.locator("#email").fill("vendedor@example.test");
  await page.locator("#senha").fill("simulado-local");
  await page.locator("form button:not([type=button])").click();
  await page.waitForURL(base+"/");
  await page.goto(privada);
  const abrir = page.getByRole("link",{name:/Abrir proposta/});
  assert.equal(await abrir.getAttribute("href"),publica);
  const compartilhar = new URL(await page.getByRole("link",{name:/Compartilhar pelo/}).getAttribute("href"));
  assert.equal(compartilhar.origin,"https://wa.me");
  assert(compartilhar.searchParams.get("text").includes(publica));
  await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
    writeText:async texto=>{ window.linkCopiado=texto; },
  }}));
  const copiar = page.getByRole("button",{name:"Copiar link"});
  await copiar.click();
  await page.getByText("Link copiado.").waitFor();
  assert.equal(await page.evaluate(()=>window.linkCopiado),publica);
  await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:undefined}));
  await copiar.click();
  await page.getByText(/Não foi possível copiar/).waitFor();
  for (const tipo of ["revogada","fora"]) {
    revogada = tipo==="revogada";
    fora = tipo==="fora";
    await page.reload();
    await page.locator("h1").waitFor();
    assert.equal(await abrir.count(),0);
    assert.equal(await copiar.count(),0);
    assert(!(await page.content()).includes(publica));
  }
  console.log("OK acesso privado, copiar, falha de cópia, compartilhamento, revogação e fora da tabela");
}

executar().then(async()=>{await navegador.close();process.exit(0);}).catch(async erro=>{
  console.error(erro.name, erro.message.split("\n")[0].slice(0,120), erro.stack.split("\n").find(l=>l.includes("proposta.mjs")));
  await navegador?.close();
  process.exit(1);
});
