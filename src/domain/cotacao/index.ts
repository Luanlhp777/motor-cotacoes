import { calcularPlanos, proporcional } from "./planos";
import type { Catalogo, EntradaCotacao, ForaDaTabela, ResultadoCotacao, Veiculo } from "./tipos";
import { entradaValida, erro, inteiro } from "./validacao";
import { classificar } from "./veiculo";

export type * from "./tipos";
export { normalizar } from "./veiculo";

export function validade(data: string): string {
  const dia = new Date(data + "T00:00:00Z");
  dia.setUTCDate(dia.getUTCDate() + 7);
  return dia.toISOString().split("T")[0];
}

export function calcularCotacao(entrada: EntradaCotacao, catalogo: Catalogo): ResultadoCotacao {
  if (!entradaValida(entrada)) return erro("entrada_invalida", "Confira os dados da cotação.");
  const { data, tipo, marca, modelo, ano_modelo, placa, valor_fipe_centavos: fipe } = entrada;
  const base = catalogo.bases.find(b => b.id === entrada.base);
  if (!base) return erro("base_inexistente", "Base não encontrada.");
  const uf = entrada.uf?.trim().toUpperCase() || null;
  if (!uf && base.regionais.length !== 1) {
    return erro("uf_obrigatoria", "Escolha o estado de circulação");
  }
  const regional = catalogo.regionais.find(r =>
    uf ? r.ufs.some(sigla => sigla.toUpperCase() === uf) : r.id === base.regionais[0]);
  if (!regional) return erro("uf_sem_regional", "Estado sem regional.");
  if (!base.regionais.includes(regional.id)) {
    return erro("regional_fora_da_base", "Esta base não atende a regional.");
  }

  const tabela = catalogo.tabelas
    .filter(t => t.regional === regional.id && t.vigente_de <= data &&
      (!t.vigente_ate || data <= t.vigente_ate))
    .sort((a, b) => b.vigente_de.localeCompare(a.vigente_de))[0];
  if (!tabela) return erro("sem_tabela_vigente", "Não há tabela vigente nesta data.");

  const veiculo: Veiculo = { tipo, marca, modelo, ano_modelo, placa, uf, valor_fipe_centavos: fipe };
  const contexto = {
    data, valida_ate: validade(data), base: base.id, veiculo,
    regional: regional.id, nome_regional: regional.nome,
    tabela: tabela.id, nome_tabela: tabela.nome,
  };
  const cobertura = classificar(veiculo, catalogo, tabela.lista_de_veiculos);
  const categoria = cobertura?.categoria.id ?? null;
  function fora(motivo: ForaDaTabela["motivo"], teto: number | null = null): ForaDaTabela {
    return {
      ...contexto, status: "fora_da_tabela", categoria, motivo, planos: [],
      teto_centavos: teto,
      cobre_desde: motivo === "ano_nao_coberto" ? cobertura?.anoMinimo ?? null : null,
    };
  }
  if (!cobertura || !categoria) return fora("nao_coberto");
  if (ano_modelo != null && cobertura.anoMinimo != null && ano_modelo < cobertura.anoMinimo) {
    return fora("ano_nao_coberto");
  }

  const faixas = tabela.faixas.filter(f => f.categoria === categoria);
  if (!faixas.length) return fora("sem_faixa");
  const teto = Math.max(...faixas.map(f => f.fipe_ate_centavos));
  if (fipe > teto) return fora("acima_do_teto", teto);
  const faixa = faixas.find(f => f.fipe_de_centavos <= fipe && fipe <= f.fipe_ate_centavos);
  if (!faixa) return fora("sem_faixa");

  const adesao = faixa.adesao_centavos ?? tabela.adesao_padrao_centavos;
  const parte = faixa.participacao;
  if (!inteiro(adesao) || !inteiro(parte.tipo === "fixa" ? parte.centavos : parte.bps)) {
    return erro("catalogo_invalido", "Adesão ou participação inválida.");
  }
  const valor = parte.tipo === "fixa" ? parte.centavos : proporcional(fipe, parte.bps, 10000);
  if (!inteiro(valor)) return erro("catalogo_invalido", "Participação fora do limite seguro.");

  const planos = calcularPlanos(entrada, catalogo, regional.id, faixa, adesao);
  if (!Array.isArray(planos)) return planos;
  const escolhido = planos.find(p => p.selecionado);
  return {
    ...contexto, status: "ok", categoria, planos,
    faixa: [faixa.fipe_de_centavos, faixa.fipe_ate_centavos],
    participacao: {
      tipo: parte.tipo, bps: parte.tipo === "percentual" ? parte.bps : null, valor_centavos: valor,
    },
    cobra_rastreador: faixa.cobra_rastreador,
    adesao_original_centavos: adesao,
    adesao_final_centavos: escolhido?.adesao_final_centavos ?? adesao,
  };
}
