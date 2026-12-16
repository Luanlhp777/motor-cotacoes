import type { Catalogo, EntradaCotacao, ErroCotacao, Faixa, PlanoCotado } from "./tipos";
import { erro, inteiro } from "./validacao";

// Numerador exato mesmo quando o produto excede Number.MAX_SAFE_INTEGER.
export function proporcional(valor: number, fator: number, divisor: number): number {
  const denominador = BigInt(divisor);
  return Number((BigInt(valor) * BigInt(fator) + denominador / BigInt(2)) / denominador);
}

export function calcularPlanos(
  entrada: EntradaCotacao, catalogo: Catalogo, regional: string, faixa: Faixa, adesao: number,
): PlanoCotado[] | ErroCotacao {
  const disponiveis = catalogo.planos
    .filter(p => p.tipo_veiculo === entrada.tipo &&
      p.regionais.includes(regional) && faixa.mensalidades[p.id] != null)
    .sort((a, b) => a.ordem - b.ordem);
  if (!disponiveis.length) return erro("sem_plano_na_faixa", "Nenhum plano na faixa.");
  if (entrada.plano != null && !disponiveis.some(p => p.id === entrada.plano)) {
    return erro("plano_indisponivel", "Plano indisponível para esta cotação.");
  }

  const planos: PlanoCotado[] = [];
  for (const plano of disponiveis) {
    const composicao = plano.composicao[regional];
    const original = faixa.mensalidades[plano.id];
    if (!composicao || !inteiro(original)) {
      return erro("catalogo_invalido", "Composição ou mensalidade inválida.");
    }

    const servicos: string[] = [];
    for (const item of composicao.servicos) {
      const servico = catalogo.servicos.find(s => s.id === item.servico);
      if (!servico) return erro("catalogo_invalido", "Serviço não cadastrado.");
      servicos.push(item.detalhe ? servico.nome + " — " + item.detalhe : servico.nome);
    }

    const pedidos = new Set(entrada.adicionais?.[plano.id]);
    const ofertas = composicao.adicionais;
    const marcados = ofertas.map(o => o.adicional).filter(id => pedidos.has(id));
    const adicionais: PlanoCotado["adicionais"] = [];
    let total = 0;
    for (const { adicional, preco_centavos } of ofertas) {
      const extra = catalogo.adicionais.find(a => a.id === adicional);
      if (!extra || !inteiro(preco_centavos)) {
        return erro("catalogo_invalido", "Adicional ou preço inválido.");
      }
      const marcado = pedidos.has(adicional);
      if (marcado && extra.conflita_com.some(id => marcados.includes(id))) {
        return erro("adicionais_conflitantes", "Adicionais incompatíveis no plano " + plano.nome);
      }
      adicionais.push({ id: adicional, nome: extra.nome, preco_centavos, marcado });
      if (marcado) total += preco_centavos;
    }

    const subtotal = original + total;
    if (!inteiro(subtotal)) return erro("catalogo_invalido", "Mensalidade fora do limite seguro.");
    planos.push({
      plano: plano.id,
      nome: plano.nome,
      selecionado: plano.id === entrada.plano,
      servicos,
      qtd_servicos: servicos.length,
      adicionais,
      adicionais_marcados: marcados,
      adicionais_centavos: total,
      mensalidade_original_centavos: original,
      cupom_pct: entrada.cupom_pct ?? null,
      mensalidade_final_centavos: proporcional(subtotal, 100 - (entrada.cupom_pct ?? 0), 100),
      adesao_original_centavos: adesao,
      adesao_final_centavos: entrada.adesoes?.[plano.id] ?? adesao,
    });
  }
  return planos;
}
