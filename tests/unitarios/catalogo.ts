import type { Catalogo, EntradaCotacao, Faixa, Plano } from "../../src/domain/cotacao";

export const entrada: EntradaCotacao = {
  data: "2024-02-23", base: "loja", uf: "sp", tipo: "carro",
  marca: "Acme", modelo: "X 2 Plus", ano_modelo: 2015, valor_fipe_centavos: 105,
};

function plano(id: string, ordem: number): Plano {
  return {
    id, nome: "Plano " + id, tipo_veiculo: "carro", ordem, regionais: ["r"],
    composicao: {
      r: {
        servicos: [{ servico: "b", detalhe: "20 km" }, { servico: "a" }],
        adicionais: [
          { adicional: "x", preco_centavos: 5 },
          { adicional: "y", preco_centavos: 15 },
        ],
      },
    },
  };
}

export function criarCatalogo(): Catalogo {
  const faixa: Faixa = {
    categoria: "c", fipe_de_centavos: 0, fipe_ate_centavos: 105,
    adesao_centavos: null, participacao: { tipo: "percentual", bps: 1000 },
    cobra_rastreador: true, mensalidades: { simples: 100, completo: 205 },
  };
  return {
    bases: [{ id: "loja", nome: "Loja", regionais: ["r"] }],
    regionais: [{ id: "r", nome: "Região", ufs: ["SP"] }, { id: "s", nome: "Outra", ufs: ["PR"] }],
    categorias: [
      { id: "c", nome: "Comum", tipo_veiculo: "carro", desempate: 2 },
      { id: "i", nome: "Especial", tipo_veiculo: "carro", desempate: 1 },
      { id: "t", nome: "Carga", tipo_veiculo: "caminhao", desempate: 1 },
    ],
    listas_de_veiculos: {
      lista: { c: [{ marca: "Á-C.M.E", ano_minimo: 2015, familias: ["X-2"], versoes: [] }] },
    },
    servicos: [{ id: "a", nome: "Seguro" }, { id: "b", nome: "Reboque" }],
    adicionais: [
      { id: "x", nome: "Extra", preco_centavos: 90, conflita_com: [] },
      { id: "y", nome: "Outro", preco_centavos: 60, conflita_com: ["x"] },
    ],
    planos: [plano("completo", 2), plano("simples", 1)],
    tabelas: [{
      id: "atual", nome: "Atual", regional: "r", lista_de_veiculos: "lista",
      vigente_de: "2024-01-01", vigente_ate: null, adesao_padrao_centavos: 42,
      teto_centavos: { c: 200 },
      faixas: [faixa, {
        ...faixa, fipe_de_centavos: 106, fipe_ate_centavos: 200, adesao_centavos: 0,
        participacao: { tipo: "fixa", centavos: 12 }, mensalidades: { completo: 300 },
      }],
    }],
  };
}
