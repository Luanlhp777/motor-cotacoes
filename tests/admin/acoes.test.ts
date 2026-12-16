import { beforeEach, afterEach, expect, test, vi } from "vitest";
import { salvar } from "../../src/app/admin/acoes";
import { configuracao, perfil } from "../../src/admin/validacao";

const db = vi.hoisted(()=>({
  auth:{getUser:vi.fn()},from:vi.fn(),select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn(),rpc:vi.fn(),
  insert:vi.fn(),update:vi.fn(),single:vi.fn(),criar:vi.fn(),cliente:vi.fn(),
}));
vi.mock("server-only",()=>({}));
vi.mock("../../src/lib/supabase/server",()=>({criarClienteServidor:async()=>db}));
vi.mock("@supabase/supabase-js",()=>({createClient:db.cliente}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
const id = crypto.randomUUID();
const admin = {id,ativo:true,papel:"administrador",nome:"Gestor"};
const usuario = {modulo:"usuarios",nome:"Exemplo",base:"local",whatsapp:"+5511912345678",papel:"vendedor",
  ativo:"on",email:"local@example.test",senha:"simulada-local"};
const faixa = {tabela:"t",categoria:"c",de:"1,00",ate:"1.000,00",participacao_tipo:"percentual",participacao:"7,55",
  planos:"p","mensal:p":"0,01"};
function form(obj:Record<string,string|undefined>){
  const f = new FormData();
  for (const [k,v] of Object.entries(obj)) if (v !== undefined) f.set(k,v);
  return f;
}
beforeEach(()=>{
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","http://127.0.0.1");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY","sb_publishable_local");
  vi.stubEnv("SUPABASE_SECRET_KEY","sb_secret_"+crypto.randomUUID());
  for (const m of [db.from,db.select,db.eq,db.update,db.insert]) m.mockReturnValue(db);
  db.auth.getUser.mockResolvedValue({data:{user:{id}}});
  db.maybeSingle.mockResolvedValueOnce({data:admin}).mockResolvedValue({data:{id:"local"}});
  db.cliente.mockReturnValue({auth:{admin:{createUser:db.criar}}});
});
afterEach(()=>{vi.unstubAllEnvs();});
test.each([null,{...admin,ativo:false},{...admin,papel:"vendedor",base_id:"b",base:{nome:"Loja"},whatsapp:usuario.whatsapp}])(
  "perfil sem autorização não pode criar usuário nem editar catálogo",async dados=>{
    db.maybeSingle.mockReset().mockResolvedValue({data:dados});
    expect(await salvar(form({...usuario,papel:"administrador"}))).toHaveProperty("erro");
    expect(await salvar(form({modulo:"adicionais",nome:"Item",preco:"1"}))).toHaveProperty("erro");
    expect(db.cliente).not.toHaveBeenCalled();
    expect(db.rpc).not.toHaveBeenCalled();
  });
test("base inexistente impede provisionamento antes de criar a conta",async()=>{
  expect(await salvar(form({...usuario,base:"ausente"}))).toHaveProperty("erro");
  expect(db.cliente).not.toHaveBeenCalled();
});
test("cadastro vincula o ID emitido pelo Auth sem copiar credenciais",async()=>{
  const novo = crypto.randomUUID();
  db.criar.mockResolvedValue({data:{user:{id:novo}}});
  db.single.mockResolvedValue({data:{id:novo}});
  expect(await salvar(form(usuario))).toEqual({id:novo});
  expect(db.insert).toHaveBeenCalledWith({id:novo,nome:"Exemplo",ativo:true,base_id:"local",papel:"vendedor",whatsapp:usuario.whatsapp});
});
test("vínculo incompleto é informado sem expor falha interna",async()=>{
  db.criar.mockResolvedValue({data:{user:{id:crypto.randomUUID()}}});
  db.single.mockResolvedValue({error:{message:"interno"}});
  expect(await salvar(form(usuario))).toEqual({erro:expect.stringMatching(/vínculo não confirmado/)});
});
test("falha no Auth não cria perfil",async()=>{
  db.criar.mockResolvedValue({error:{message:"interno"}});
  expect(await salvar(form(usuario))).toHaveProperty("erro");
  expect(db.insert).not.toHaveBeenCalled();
});
test("edição usa sessão e dispensa cliente privilegiado",async()=>{
  const outro = crypto.randomUUID();
  db.single.mockResolvedValue({data:{id:outro}});
  expect(await salvar(form({...usuario,id:outro}))).toEqual({id:outro});
  expect(db.cliente).not.toHaveBeenCalled();
  expect(db.eq).toHaveBeenCalledWith("id",outro);
});
test.each([{base:""},{whatsapp:"123"},{papel:"admin"},{id}])("recusa perfil inconsistente ou rebaixamento próprio",dados=>{
  expect(()=>perfil(form({...usuario,...dados}),id)).toThrow();
});
test("converte centavos e pontos-base sem arredondar",()=>{
  expect(configuracao("faixas",form(faixa))).toMatchObject({participacao_bps:755,participacao_centavos:null,
    fipe_ate_centavos:100000,adesao_centavos:null,mensalidades:[{plano_id:"p",valor_centavos:1}]});
  expect(configuracao("faixas",form({...faixa,participacao_tipo:"fixa",adesao:"0"})))
    .toMatchObject({participacao_centavos:755,participacao_bps:null,adesao_centavos:0});
});
test.each([{participacao:"1,123"},{participacao:"-1"},{de:"1001"},{ate:"1.55"},{"mensal:p":""}])("recusa faixa inválida",dados=>{
  expect(()=>configuracao("faixas",form({...faixa,...dados}))).toThrow();
});
test.each([
  ["regionais",{nome:"X",ufs:"ZZ"}],["bases",{nome:"X",publico:"outro"}],["servicos",{nome:" ",tipo:"A"}],
  ["adicionais",{nome:"X",preco:"-0,01"}],["planos",{nome:"X",ordem:"-1",tipo:"moto"}],
  ["tabelas",{id:"t",nome:"X",inicio:"2026-02-30",adesao:"0"}],["tabelas",{id:"t",nome:"X",inicio:"2026-02-01",fim:"2026-01-01",adesao:"0"}],
  ["composicao",{id:"p",regional:"r"}],
] as [string,Record<string,string>][])("valida %s", (modulo,dados)=>{
  expect(()=>configuracao(modulo,form(dados))).toThrow();
});
test("composição só inclui serviços e preços selecionados",()=>{
  const f = form({id:"p",regional:"r",atende:"on",servicos:"s","ordem:s":"3","detalhe:s":"Teste",
    adicionais:"a","preco:a":"20,05","preco:b":"50"});
  expect(configuracao("composicao",f)).toMatchObject({servicos:[{ordem:3,servico_id:"s",detalhe:"Teste"}],
    adicionais:[{ordem:0,adicional_id:"a",preco_centavos:2005}]});
});
