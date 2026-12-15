import { expect, test } from "vitest";
import { centavos, reais, Invalido, lerCliente, lerVeiculo, prepararNegociacao } from "../../src/comercial/dados";

function formulario(alteracoes: Record<string, string> = {}) {
  const form = new FormData();
  const dados = {
    nome: " José  Teste ", celular: "+55 (11) 91234-5678", email: "ANA@example.test",
    placa: "abc-1234", tipo: "moto", marca: "Marca", modelo: "Modelo", ano_modelo: "2022",
    uf: "sp", valor: "1.203,01", ...alteracoes,
  };
  for (const [chave, valor] of Object.entries(dados)) form.set(chave, valor);
  return form;
}

test("normaliza campos e prepara criação conjunta sem dados de autorização", () => {
  expect(prepararNegociacao(formulario({ vendedor_id:"externo", papel:"administrador", etapa_id:"venda" }))).toEqual({
    p_cliente_id: null, p_veiculo_id: null,
    p_cliente: { nome:"José Teste", celular:"11912345678", email:"ana@example.test" },
    p_veiculo: { placa:"ABC1234", tipo:"moto", marca:"Marca", modelo:"Modelo", ano_modelo:2022,
      uf:"SP", valor_fipe_centavos:120301 },
  });
});

test.each([["nome"," "],["nome","123"],["celular","1191234"],["email","x@"]])("recusa cliente %s %s", (campo, valor) => {
  expect(() => lerCliente(formulario({[campo]:valor}))).toThrow(Invalido);
});

test.each([["placa","ABCX123"],["tipo","barco"],["uf","ZZ"],["marca",""],["modelo"," "],
  ["ano_modelo","3000"],["ano_modelo","20"],["valor","-10"],["valor","10,123"],["valor","1.23"],["valor","90071992547409,92"]])
("recusa veículo %s %s", (campo, valor) => {
  expect(() => lerVeiculo(formulario({[campo]:valor}))).toThrow(Invalido);
});

test("placa Mercosul e centavos exatos nos limites", () => {
  expect(lerVeiculo(formulario({ placa: "abc1d23" })).placa).toBe("ABC1D23");
  for (const v of [0,1,10,99,101,100000,Number.MAX_SAFE_INTEGER]) expect(centavos(reais(v))).toBe(v);
  expect(centavos("R$ 1.203,5")).toBe(120350);
});

test("recusa seleção inválida ou veículo sem cliente", () => {
  expect(() => prepararNegociacao(formulario({cliente_id:"inválido"}))).toThrow(Invalido);
  expect(() => prepararNegociacao(formulario({veiculo_id:crypto.randomUUID()}))).toThrow(Invalido);
});
