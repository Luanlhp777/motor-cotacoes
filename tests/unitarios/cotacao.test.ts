import { expect, test } from "vitest";
import { calcularCotacao, normalizar, type EntradaCotacao } from "../../src/domain/cotacao";
import { criarCatalogo, entrada } from "./catalogo";

function cotar(campos: Partial<EntradaCotacao> = {}, catalogo = criarCatalogo()) {
  return calcularCotacao({ ...entrada, ...campos }, catalogo);
}

test.each(["carro","moto","caminhao"] as const)("R12 e R13 exigem tipos compatíveis para %s",tipo=>{
  const c = criarCatalogo();
  c.categorias = [{...c.categorias[0],tipo_veiculo:tipo}];
  const [incompativel,compativel] = c.planos;
  incompativel.tipo_veiculo = tipo === "carro" ? "moto" : "carro";
  compativel.tipo_veiculo = tipo;
  c.tabelas[0].faixas[0].mensalidades.simples = 0;
  expect(cotar({tipo},c)).toMatchObject({status:"ok",planos:[{plano:"simples",mensalidade_original_centavos:0}]});
  expect(cotar({tipo,plano:"completo"},c)).toMatchObject({codigo:"plano_indisponivel"});
  compativel.regionais = [];
  expect(cotar({tipo},c)).toMatchObject({codigo:"sem_plano_na_faixa"});
  compativel.regionais = ["r"];
  compativel.tipo_veiculo = incompativel.tipo_veiculo;
  expect(cotar({tipo},c)).toMatchObject({codigo:"sem_plano_na_faixa"});
});

test.each([
  { data: "2023-02-29" }, { data: "01/02/2024" }, { marca: "---" }, { modelo: "" },
  { tipo: "barco" }, { ano_modelo: -1 }, { valor_fipe_centavos: -1 },
  { valor_fipe_centavos: 1.2 }, { valor_fipe_centavos: Number.MAX_SAFE_INTEGER + 1 },
  { adicionais: { simples: "x" } }, { adesoes: { simples: -1 } },
  { adesoes: { simples: 1.5 } }, { cupom_pct: 0 }, { cupom_pct: 20 },
])("rejeita entrada inválida %j", campos => {
  expect(cotar(campos as Partial<EntradaCotacao>)).toMatchObject({
    status: "erro", codigo: "entrada_invalida",
  });
});

test.each([
  [{ base: "outra" }, "base_inexistente"],
  [{ uf: "xx" }, "uf_sem_regional"],
  [{ uf: "PR" }, "regional_fora_da_base"],
  [{ data: "2023-12-31" }, "sem_tabela_vigente"],
  [{ plano: "extra" }, "plano_indisponivel"],
] as const)("retorna %j com erro %s", (campos, codigo) => {
  expect(cotar(campos)).toMatchObject({ status: "erro", codigo });
});

test("só infere a regional sem UF quando há uma única opção", () => {
  const c = criarCatalogo();
  expect(cotar({ uf: null }, c)).toMatchObject({ status: "ok", regional: "r" });
  c.bases[0].regionais.push("s");
  expect(cotar({ uf: "" }, c)).toMatchObject({ status: "erro", codigo: "uf_obrigatoria" });
});

test("vigência inclusiva, sobreposição e lista da tabela mais recente", () => {
  const c = criarCatalogo();
  c.listas_de_veiculos.outra = {};
  c.tabelas.push({
    ...c.tabelas[0], id: "curta", lista_de_veiculos: "outra",
    vigente_de: "2024-02-01", vigente_ate: "2024-02-02",
  });
  for (const data of ["2024-02-01", "2024-02-02"]) {
    expect(cotar({ data }, c)).toMatchObject({ tabela: "curta", motivo: "nao_coberto" });
  }
  expect(cotar({ data: "2024-02-03" }, c)).toMatchObject({ tabela: "atual", status: "ok" });
});

test("validade considera dia bissexto e mudança de ano", () => {
  expect(cotar()).toMatchObject({ valida_ate: "2024-03-01" });
  expect(cotar({ data: "2024-12-30" })).toMatchObject({ valida_ate: "2025-01-06" });
});

test("normaliza ambos os lados e restringe por marca e tipo", () => {
  expect(normalizar("São-Á 1.6 /ê")).toBe("SAOA16E");
  expect(cotar({ marca: "Outra" })).toMatchObject({ motivo: "nao_coberto", planos: [] });
  expect(cotar({ tipo: "moto" })).toMatchObject({ motivo: "nao_coberto" });
  expect(cotar({ tipo: "caminhao" })).toMatchObject({ categoria: "t", motivo: "sem_faixa" });
});

test("ordena por versão exata, maior prefixo e menor desempate", () => {
  const c = criarCatalogo();
  const lista = c.listas_de_veiculos.lista;
  lista.i = [{ marca: "Acme", ano_minimo: null, familias: ["X"], versoes: [] }];
  expect(cotar({}, c)).toMatchObject({ categoria: "c" });
  lista.i[0].familias.push("X2");
  expect(cotar({}, c)).toMatchObject({ categoria: "i" });
  lista.i[0].familias.push("X2 Pl");
  lista.c[0].versoes.push("X2 PLÚS");
  expect(cotar({}, c)).toMatchObject({ categoria: "c" });
  lista.i[0].versoes.push("x2-plus");
  expect(cotar({}, c)).toMatchObject({ categoria: "i" });
});

test("ano mínimo só é avaliado quando informado", () => {
  expect(cotar({ ano_modelo: 2014 })).toMatchObject({
    status: "fora_da_tabela", motivo: "ano_nao_coberto", cobre_desde: 2015, planos: [],
  });
  expect(cotar({ ano_modelo: 2015 }).status).toBe("ok");
  expect(cotar({ ano_modelo: undefined }).status).toBe("ok");
});

test.each([[0, 0, 105], [105, 0, 105], [106, 106, 200], [200, 106, 200]])(
  "FIPE %i pertence à faixa inclusiva %i–%i", (valor, inicio, fim) => {
    expect(cotar({ valor_fipe_centavos: valor })).toMatchObject({ status: "ok", faixa: [inicio, fim] });
  },
);

test("não substitui o valor acima do teto e não preenche lacunas", () => {
  const c = criarCatalogo();
  c.tabelas[0].faixas[0].fipe_ate_centavos = 104;
  expect(cotar({}, c)).toMatchObject({ motivo: "sem_faixa" });
  expect(cotar({ valor_fipe_centavos: 201 }, c)).toMatchObject({
    motivo: "acima_do_teto", teto_centavos: 200, planos: [], veiculo: { valor_fipe_centavos: 201 },
  });
});

test("disponibilidade exige mensalidade e regional habilitada", () => {
  const c = criarCatalogo();
  c.planos[0].regionais = [];
  expect(cotar({}, c)).toMatchObject({ planos: [{ plano: "simples" }] });
  expect(cotar({ valor_fipe_centavos: 120 }, c)).toMatchObject({ codigo: "sem_plano_na_faixa" });
});

test("conflito unilateral só impede marcações no mesmo plano", () => {
  expect(cotar({ adicionais: { simples: ["x", "y"] } })).toMatchObject({
    status: "erro", codigo: "adicionais_conflitantes",
  });
  expect(cotar({ adicionais: { simples: ["x"], completo: ["y"] } }).status).toBe("ok");
});

test("ignora adicional cadastrado mas ausente da composição, inclusive em conflitos", () => {
  const c = criarCatalogo();
  c.planos[1].composicao.r.adicionais.shift();
  const resultado = cotar({ adicionais: { simples: ["x", "y"] } }, c);
  expect(resultado).toMatchObject({
    status: "ok",
    planos: [
      { adicionais: [{ id: "y", marcado: true }], adicionais_centavos: 15 },
      { adicionais_marcados: [] },
    ],
  });
});

test("recusa valores fracionários no catálogo antes de calcular", () => {
  const c = criarCatalogo();
  c.tabelas[0].faixas[0].mensalidades.simples = 10.5;
  expect(cotar({}, c)).toMatchObject({ status: "erro", codigo: "catalogo_invalido" });
});

test("preserva os centavos quando a multiplicação intermediária excede o inteiro seguro", () => {
  const c = criarCatalogo();
  c.tabelas[0].faixas[0].mensalidades.simples = 9_000_000_000_000_005;
  expect(cotar({ cupom_pct: 10 }, c)).toMatchObject({
    planos: [{ mensalidade_final_centavos: 8_100_000_000_000_005 }, { plano: "completo" }],
  });
});

test.each([[5, 100, 195], [10, 95, 185], [15, 89, 174]])(
  "cupom de %i%% incide após extras e preserva adesão e participação", (cupom, simples, completo) => {
    const resultado = cotar({
      cupom_pct: cupom, adicionais: { simples: ["x", "x", "inexistente"] },
      plano: "simples", adesoes: { simples: 0, completo: 100 },
    });
    expect(resultado).toMatchObject({
      status: "ok", adesao_original_centavos: 42, adesao_final_centavos: 0,
      participacao: { tipo: "percentual", bps: 1000, valor_centavos: 11 }, cobra_rastreador: true,
      planos: [
        {
          plano: "simples", selecionado: true, cupom_pct: cupom,
          adicionais_marcados: ["x"], adicionais_centavos: 5,
          mensalidade_original_centavos: 100, mensalidade_final_centavos: simples,
          adesao_original_centavos: 42, adesao_final_centavos: 0,
        },
        {
          plano: "completo", selecionado: false, adicionais_centavos: 0,
          mensalidade_final_centavos: completo, adesao_final_centavos: 100,
        },
      ],
    });
  },
);

test("mantém adesão padrão sem escolha e respeita adesão de faixa igual a zero", () => {
  expect(cotar({ adesoes: { simples: 10 } })).toMatchObject({ adesao_final_centavos: 42 });
  expect(cotar({ valor_fipe_centavos: 110 })).toMatchObject({
    adesao_original_centavos: 0, participacao: { tipo: "fixa", bps: null, valor_centavos: 12 },
  });
});

test("participação arredonda abaixo, no meio e acima de meio centavo", () => {
  for (const [fipe, esperado] of [[94, 9], [95, 10], [96, 10]]) {
    expect(cotar({ valor_fipe_centavos: fipe })).toMatchObject({
      participacao: { valor_centavos: esperado },
    });
  }
});

test("retrato preserva textos e preços mesmo depois de alterações na origem", () => {
  const c = criarCatalogo();
  const original = structuredClone(c);
  const e = { ...entrada, adicionais: { simples: ["x"] } };
  const resultado = calcularCotacao(e, c);
  expect(c).toEqual(original);
  expect(calcularCotacao(e, c)).toEqual(resultado);
  c.servicos[1].nome = "Novo nome";
  c.planos[1].composicao.r.adicionais[0].preco_centavos = 999;
  e.adicionais.simples.length = 0;
  e.modelo = "Outro";
  expect(resultado.status).toBe("ok");
  if (resultado.status !== "ok") throw new Error("Cotação ausente");
  expect(resultado.veiculo.modelo).toBe(entrada.modelo);
  expect(resultado.planos[0]).toMatchObject({
    nome: "Plano simples", servicos: ["Reboque — 20 km", "Seguro"],
    adicionais: [
      { id: "x", nome: "Extra", preco_centavos: 5, marcado: true },
      { id: "y", nome: "Outro", preco_centavos: 15, marcado: false },
    ],
  });
});
