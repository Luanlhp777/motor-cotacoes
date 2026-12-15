import { afterEach, expect, test, vi } from "vitest";
import { consultarFipe } from "../../src/comercial/fipe";
import { Invalido, lerVeiculo, reais } from "../../src/comercial/dados";

const consultar = (params: string) => consultarFipe(new URLSearchParams(params));
const completo = "tipo=carro&marca=1&modelo=2&ano=2020-1";
const resposta = { brand:"Marca", model:"Modelo", modelYear:2020, price:"R$ 12.345,67" };
afterEach(() => { vi.unstubAllGlobals(); });

const anos = "tipo=carro&marca=1&modelo=2";
const zeroKm = anos + "&ano=32000-5";

test("preserva as opções de ano convencional e zero km na mesma lista", async () => {
  const opcoes = [{code:"2026-5", name:"2026 Flex"}, {code:"32000-5", name:"Zero KM Flex"}];
  vi.stubGlobal("fetch", async () => Response.json(opcoes));
  expect(await consultar(anos)).toEqual({opcoes});
});

test.each([32000, undefined, null, 1800])("zero km com modelYear %s conserva o preço sem inferir ano", async modelYear => {
  const fetch = vi.fn().mockResolvedValue(Response.json({...resposta, modelYear}));
  vi.stubGlobal("fetch", fetch);
  expect(await consultar(zeroKm)).toEqual({ano:null, marca:"Marca", modelo:"Modelo", valor:1234567});
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/years\/32000-5$/), expect.anything());
});

test("zero km preserva ano-modelo real fornecido pela FIPE", async () => {
  vi.stubGlobal("fetch", async () => Response.json({...resposta, modelYear:2026}));
  expect(await consultar(zeroKm)).toMatchObject({ano:2026, valor:1234567});
});

test("zero km exige ano manual válido para salvar e mantém os campos consultados", async () => {
  vi.stubGlobal("fetch", async () => Response.json({...resposta, modelYear:32000}));
  const resultado = await consultar(zeroKm);
  if ("opcoes" in resultado) throw new Error("Esperado preço FIPE");
  const form = new FormData();
  for (const [campo,valor] of Object.entries({
    tipo:"carro", placa:"ABC1D23", uf:"SP", marca:resultado.marca, modelo:resultado.modelo,
    valor:reais(resultado.valor), ano_modelo:String(resultado.ano ?? ""),
  })) form.set(campo, valor);
  expect(() => lerVeiculo(form)).toThrow(Invalido);
  form.set("ano_modelo", "32000");
  expect(() => lerVeiculo(form)).toThrow(Invalido);
  form.set("ano_modelo", "2026");
  expect(lerVeiculo(form)).toMatchObject({ano_modelo:2026, marca:"Marca", modelo:"Modelo", valor_fipe_centavos:1234567});
});

test("zero km sem preço válido mantém o erro do provedor", async () => {
  vi.stubGlobal("fetch", async () => Response.json({...resposta, modelYear:32000, price:null}));
  await expect(consultar(zeroKm)).rejects.toMatchObject({status:502});
});

test.each([
  ["tipo=moto","motorcycles/brands","1"],
  ["tipo=caminhao&marca=1","trucks/brands/1/models","2"],
  ["tipo=carro&marca=1&modelo=2","cars/brands/1/models/2/years","2020-1"],
])("monta caminho FIPE v2 para %s", async (params, caminho, code) => {
  const opcoes = [{code, name:"Teste"}];
  const fetch = vi.fn().mockResolvedValue(Response.json(opcoes));
  vi.stubGlobal("fetch", fetch);
  expect(await consultar(params)).toEqual({opcoes});
  expect(fetch).toHaveBeenCalledWith("https://fipe.parallelum.com.br/api/v2/" + caminho,
    expect.objectContaining({signal:expect.any(AbortSignal),redirect:"error"}));
});

test("detalhes retornam centavos", async () => {
  vi.stubGlobal("fetch", async () => Response.json(resposta));
  expect(await consultar(completo)).toEqual({ano:2020, marca:"Marca", modelo:"Modelo", valor:1234567});
});

test.each(["tipo=barco","tipo=moto&marca=../","tipo=carro&modelo=2","tipo=carro&ano=2020-1"])
("não chama provedor com seleção inválida %s", async params => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  await expect(consultar(params)).rejects.toMatchObject({status:400});
  expect(fetch).not.toHaveBeenCalled();
});

test.each([
  [429, () => new Response(null,{status:429})],
  [502, () => new Response(null,{status:500})],
  [502, () => { throw new TypeError("offline"); }],
  [504, () => { throw new DOMException("timeout","TimeoutError"); }],
  [502, () => new Response("incompleto")],
  [502, () => Response.json({...resposta, price:""})],
  [502, () => Response.json({...resposta, modelYear:2019})],
] as const)("não inventa preço em falha %i", async (status, simular) => {
  vi.stubGlobal("fetch", simular);
  await expect(consultar(completo)).rejects.toMatchObject({status});
});
