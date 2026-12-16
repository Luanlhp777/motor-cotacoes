import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { criarNegociacao, moverEtapa, salvarCadastro } from "../../src/app/comercial-actions";
import { GET } from "../../src/app/api/fipe/route";
import { contexto, detalhe } from "../../src/comercial/consultas";

const db = vi.hoisted(() => ({
  auth:{getUser:vi.fn()}, from:vi.fn(), select:vi.fn(), eq:vi.fn(), maybeSingle:vi.fn(),
  insert:vi.fn(), update:vi.fn(), single:vi.fn(), rpc:vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/supabase/server", () => ({ criarClienteServidor:async () => db }));
vi.mock("next/navigation", () => ({
  redirect:(url:string) => { throw new Error("redirect " + url); },
  notFound:() => { throw new Error("404"); },
}));
vi.mock("next/cache", () => ({revalidatePath:vi.fn()}));

const id = crypto.randomUUID();
const perfil = { id:crypto.randomUUID(), nome:"Teste", papel:"vendedor", ativo:true, base_id:"teste",
  base:{nome:"Teste"}, whatsapp:"+5511990000000" };
const requisicao = new Request("http://localhost/api/fipe?tipo=moto");

function dados(campos: Record<string,string> = {}) {
  const form = new FormData();
  for (const [k,v] of Object.entries({ vendedor_id:id, papel:"vendedor", base_id:"outra", etapa:"venda",
    nome:"Cliente", email:"a@example.test", celular:"11912345678", cadastro:"clientes", ...campos })) form.set(k,v);
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", vi.fn());
  db.auth.getUser.mockResolvedValue({data:{user:{id:perfil.id}}});
  for (const metodo of [db.from, db.select, db.eq, db.insert, db.update]) metodo.mockReturnValue(db);
  db.maybeSingle.mockResolvedValue({data:perfil});
  db.single.mockResolvedValue({data:{id}});
  db.rpc.mockResolvedValue({data:id});
});
afterEach(() => { vi.unstubAllGlobals(); });

test.each([null, {...perfil,ativo:false}, {...perfil,papel:"administrador"}, {...perfil,base:null}])
("ações, páginas e API exigem vendedor ativo com base (%#)", async p => {
  db.maybeSingle.mockResolvedValue({data:p});
  for (const acao of [criarNegociacao, moverEtapa, salvarCadastro]) {
    expect((await acao({},dados({id,cliente_id:id,veiculo_id:id}))).erro).toContain("Acesso");
  }
  await expect(contexto()).rejects.toThrow("redirect /");
  expect((await GET(requisicao)).status).toBe(403);
  expect(fetch).not.toHaveBeenCalled();
  expect(db.update).not.toHaveBeenCalled();
  expect(db.rpc).not.toHaveBeenCalled();
  expect(db.insert).not.toHaveBeenCalled();
});

test("sem sessão não acessa FIPE nem cadastros", async () => {
  db.auth.getUser.mockResolvedValue({data:{user:null}});
  const r = await GET(requisicao);
  expect(r.status).toBe(401);
  expect(r.headers.get("cache-control")).toContain("no-store");
  await expect(contexto()).rejects.toThrow("redirect /login");
  expect(db.from).not.toHaveBeenCalled();
});

test("criação chama apenas RPC com IDs selecionados sem vendedor, base ou etapa do formulário", async () => {
  const cliente = crypto.randomUUID();
  await expect(criarNegociacao({},dados({cliente_id:cliente,veiculo_id:id}))).rejects.toThrow("redirect /negociacoes/" + id);
  expect(db.rpc).toHaveBeenCalledWith("criar_negociacao", {
    p_cliente_id:cliente, p_veiculo_id:id, p_cliente:null, p_veiculo:null,
  });
  expect(db.insert).not.toHaveBeenCalled();
});

test("cadastro avulso delega o responsável à sessão do banco e edição filtra proprietário", async () => {
  expect((await salvarCadastro({},dados())).sucesso).toBeTruthy();
  expect(db.insert).toHaveBeenCalledWith({nome:"Cliente", email:"a@example.test", celular:"11912345678"});
  expect(db.insert.mock.calls[0][0]).not.toHaveProperty("vendedor_id");
  expect((await salvarCadastro({},dados({id}))).sucesso).toBeTruthy();
  expect(db.update).toHaveBeenCalledWith({nome:"Cliente",email:"a@example.test",celular:"11912345678"});
  expect(db.eq).toHaveBeenCalledWith("vendedor_id",perfil.id);
  expect(db.eq).toHaveBeenCalledWith("id",id);
});

test("etapa inválida não grava e atualização sem linha visível não informa sucesso", async () => {
  expect((await moverEtapa({},dados({id,etapa:"inexistente"}))).erro).toContain("Etapa");
  expect(db.update).not.toHaveBeenCalled();
  db.single.mockResolvedValue({data:null,error:new Error("detalhe do banco")});
  const estado = await moverEtapa({},dados({id}));
  expect(db.eq).toHaveBeenCalledWith("vendedor_id",perfil.id);
  expect(db.update).toHaveBeenCalledWith({etapa_id:"venda"});
  expect(estado.erro).toBeTruthy();
  expect(estado.erro).not.toContain("detalhe do banco");
});

test("detalhe alheio ou inexistente devolve 404", async () => {
  const ctx = await contexto();
  db.maybeSingle.mockResolvedValue({data:null});
  await expect(detalhe(ctx,id)).rejects.toThrow("404");
  expect(db.eq).toHaveBeenCalledWith("vendedor_id",perfil.id);
});
