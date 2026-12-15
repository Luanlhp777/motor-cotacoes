import { beforeEach, expect, test, vi } from "vitest";
import { entrar, sair } from "../../src/app/auth-actions";
import { exigirAdministrador, exigirUsuario, exigirVendedor } from "../../src/lib/auth/acesso";

const simulado = vi.hoisted(() => ({
  auth: { getUser: vi.fn(), signInWithPassword: vi.fn(), signOut: vi.fn() },
  from: vi.fn(), select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/supabase/server", () => ({
  criarClienteServidor: async () => simulado,
}));
vi.mock("next/navigation", () => ({
  redirect: (destino: string) => { throw new Error("redirect " + destino); },
}));

const vendedor = {
  id: "p1", nome: "Exemplo", papel: "vendedor", ativo: true, base_id: "b1",
  base: { nome: "Base A" }, whatsapp: "+5511999990001",
};

function formulario(email = "pessoa@example.test", senha = "  fictícia  ") {
  const form = new FormData();
  form.set("email", email);
  form.set("senha", senha);
  form.set("papel", "administrador");
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  simulado.auth.getUser.mockResolvedValue({
    data: { user: { id: "p1", user_metadata: { papel: "administrador" } } }, error: null,
  });
  simulado.auth.signInWithPassword.mockResolvedValue({ error: null });
  simulado.auth.signOut.mockResolvedValue({ error: null });
  simulado.from.mockReturnValue(simulado);
  simulado.select.mockReturnValue(simulado);
  simulado.eq.mockReturnValue(simulado);
  simulado.maybeSingle.mockResolvedValue({ data: vendedor, error: null });
});

test.each([
  ["", "abc", "Digite um e-mail válido."],
  ["email", "abc", "Digite um e-mail válido."],
  ["a@b.test", "", "Digite sua senha."],
])("rejeita formulário incompleto ou inválido (%#)", async (email, senha, mensagem) => {
  expect(await entrar("", formulario(email, senha))).toBe(mensagem);
  expect(simulado.auth.signInWithPassword).not.toHaveBeenCalled();
});

test("login envia somente e-mail e senha, valida usuário e perfil antes de redirecionar", async () => {
  await expect(entrar("", formulario(" pessoa@example.test "))).rejects.toThrow("redirect /");
  expect(simulado.auth.signInWithPassword).toHaveBeenCalledWith({
    email: "pessoa@example.test", password: "  fictícia  ",
  });
  expect(simulado.auth.getUser).toHaveBeenCalledOnce();
  expect(simulado.from).toHaveBeenCalledWith("perfis");
  expect(simulado.eq).toHaveBeenCalledWith("id", "p1");
  expect(simulado.maybeSingle).toHaveBeenCalledOnce();
});

test.each([[400, "inválidos"], [429, "Muitas tentativas"], [500, "Não foi possível"]] as const)(
  "traduz erro %i sem propagar dados internos", async (status, mensagem) => {
    simulado.auth.signInWithPassword.mockResolvedValue({ error: { status, message: "interno" } });
    const texto = await entrar("", formulario());
    expect(texto).toContain(mensagem);
    expect(texto).not.toContain("interno");
    expect(simulado.from).not.toHaveBeenCalled();
  },
);

test.each([null, { id: "p1", is_anonymous: true }])("rejeita sessão ausente ou anônima", async user => {
  simulado.auth.getUser.mockResolvedValue({ data: { user }, error: null });
  await expect(exigirUsuario()).rejects.toMatchObject({ status: 401 });
  expect(simulado.from).not.toHaveBeenCalled();
});

test("falha na verificação da identidade impede a leitura do perfil", async () => {
  simulado.auth.getUser.mockResolvedValue({ data: { user: { id: "p1" } }, error: { status: 401 } });
  await expect(exigirUsuario()).rejects.toMatchObject({ status: 401 });
  expect(simulado.from).not.toHaveBeenCalled();
});

test.each([
  null, { ...vendedor, ativo: false }, { ...vendedor, id: "outro" },
  { ...vendedor, papel: "outro" }, { ...vendedor, base: null },
  { ...vendedor, base_id: null }, { ...vendedor, whatsapp: null },
])("nega perfil incompatível (%#) e encerra a sessão após login", async perfil => {
  simulado.maybeSingle.mockResolvedValue({ data: perfil, error: null });
  await expect(exigirUsuario()).rejects.toMatchObject({ status: 403 });
  expect(await entrar("", formulario())).toContain("Acesso não autorizado");
  expect(simulado.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
});

test("falha de consulta bloqueia acesso sem divulgar detalhes", async () => {
  simulado.maybeSingle.mockResolvedValue({ data: null, error: { message: "interno" } });
  await expect(exigirUsuario()).rejects.toMatchObject({ status: 503 });
  expect(await entrar("", formulario())).not.toContain("interno");
});

test("vendedor não herda papel de administrador dos metadados", async () => {
  expect(await exigirVendedor()).toEqual(vendedor);
  await expect(exigirAdministrador()).rejects.toMatchObject({ status: 403 });
});

test("administrador pode não ter base ou WhatsApp e não recebe o papel vendedor", async () => {
  simulado.maybeSingle.mockResolvedValue({
    data: { ...vendedor, papel: "administrador", base_id: null, base: null, whatsapp: null },
    error: null,
  });
  expect((await exigirAdministrador()).papel).toBe("administrador");
  await expect(exigirVendedor()).rejects.toMatchObject({ status: 403 });
});

test("logout encerra somente a sessão atual e redireciona", async () => {
  await expect(sair()).rejects.toThrow("redirect /login");
  expect(simulado.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
});

test("logout não informa sucesso quando o provedor falha", async () => {
  simulado.auth.signOut.mockRejectedValue(new Error("interno"));
  expect(await sair()).toBe("Não foi possível sair. Tente novamente.");
});
