import { randomUUID } from "node:crypto";
import type { Catalogo, EntradaCotacao } from "../../src/domain/cotacao";

export interface Documento extends Catalogo {
  bases: (Catalogo["bases"][number] & { publico: "interno" | "externo" })[];
  planos: (Catalogo["planos"][number] & {
    descricao: string;
    tipo_veiculo: Catalogo["categorias"][number]["tipo_veiculo"];
  })[];
  versao: string;
  casos_de_conferencia: {
    casos: { id: string; entrada: EntradaCotacao; esperado: Record<string, unknown> }[];
  };
}

const etapas = [
  { id: "novo_lead", nome: "Novo lead", ordem: 1, desfecho: null },
  { id: "cotacao", nome: "Cotação", ordem: 2, desfecho: null },
  { id: "em_negociacao", nome: "Em negociação", ordem: 3, desfecho: null },
  { id: "venda", nome: "Venda", ordem: 4, desfecho: "venda" },
  { id: "perdida", nome: "Perdida", ordem: 5, desfecho: "perdida" },
];

// Os nomes das tabelas são constantes do programa. Os valores seguem como parâmetros.
export function separarLinhas(d: Documento) {
  const composicoes = d.planos.flatMap(p => p.regionais.map(regional_id => ({
    plano_id: p.id, regional_id, itens: p.composicao[regional_id],
  })));
  const intervalos = d.tabelas.flatMap(t => t.faixas.map(faixa => ({
    tabela_id: t.id, id: randomUUID(), faixa,
  })));

  return {
    regionais: d.regionais.map(({ id, nome }) => ({ id, nome })),
    regionais_ufs: d.regionais.flatMap(r => r.ufs.map(uf => ({ regional_id: r.id, uf }))),
    bases: d.bases.map(({ id, nome, publico }) => ({ id, nome, publico })),
    bases_regionais: d.bases.flatMap(b => b.regionais.map(regional_id => ({ base_id: b.id, regional_id }))),
    categorias: d.categorias,
    listas_de_veiculos: Object.keys(d.listas_de_veiculos).map(id => ({ id })),
    marcas_por_lista: Object.entries(d.listas_de_veiculos).flatMap(([lista_id, categorias]) =>
      Object.entries(categorias).flatMap(([categoria_id, marcas]) =>
        marcas.map(m => ({ ...m, lista_id, categoria_id })))),
    servicos: d.servicos,
    adicionais: d.adicionais.map(({ id, nome, preco_centavos }) => ({ id, nome, preco_centavos })),
    conflitos_adicionais: d.adicionais.flatMap(a =>
      a.conflita_com.map(conflita_com => ({ adicional_id: a.id, conflita_com }))),
    planos: d.planos.map(({ id, nome, ordem, tipo_veiculo, descricao }) =>
      ({ id, nome, ordem, tipo_veiculo, descricao })),
    planos_regionais: composicoes.map(({ plano_id, regional_id }) => ({ plano_id, regional_id })),
    planos_servicos: composicoes.flatMap(({ plano_id, regional_id, itens }) =>
      itens.servicos.map(({ servico, detalhe }, ordem) => ({
        plano_id, regional_id, ordem, servico_id: servico, detalhe,
      }))),
    planos_adicionais: composicoes.flatMap(({ plano_id, regional_id, itens }) =>
      itens.adicionais.map(({ adicional, preco_centavos }, ordem) => ({
        plano_id, regional_id, ordem, adicional_id: adicional, preco_centavos,
      }))),
    tabelas: d.tabelas.map(t => ({
      id: t.id, nome: t.nome, regional_id: t.regional, lista_id: t.lista_de_veiculos,
      vigente_de: t.vigente_de, vigente_ate: t.vigente_ate || null,
      adesao_padrao_centavos: t.adesao_padrao_centavos,
    })),
    faixas: intervalos.map(({ tabela_id, id, faixa: f }) => ({
      id, tabela_id, categoria_id: f.categoria, fipe_de_centavos: f.fipe_de_centavos,
      fipe_ate_centavos: f.fipe_ate_centavos, adesao_centavos: f.adesao_centavos,
      cobra_rastreador: f.cobra_rastreador, participacao_tipo: f.participacao.tipo,
      participacao_centavos: f.participacao.tipo === "fixa" ? f.participacao.centavos : null,
      participacao_bps: f.participacao.tipo === "percentual" ? f.participacao.bps : null,
    })),
    mensalidades: intervalos.flatMap(({ id, faixa }) =>
      Object.entries(faixa.mensalidades).map(([plano_id, valor_centavos]) => ({
        faixa_id: id, plano_id, valor_centavos,
      }))),
    etapas_funil: etapas,
  };
}
