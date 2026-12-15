import type { Catalogo, Categoria, Marca, Veiculo } from "./tipos";

export function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
}

interface Correspondencia {
  categoria: Categoria;
  anoMinimo: number | null;
  prioridade: number;
}

// Versão exata supera qualquer comprimento de família.
function prioridade(marca: Marca, modelo: string): number {
  if (marca.versoes.some(v => normalizar(v) === modelo)) return Infinity;
  return marca.familias.reduce((maior, familia) => {
    const prefixo = normalizar(familia);
    return modelo.startsWith(prefixo) ? Math.max(maior, prefixo.length) : maior;
  }, 0);
}

export function classificar(
  veiculo: Veiculo, catalogo: Catalogo, listaId: string,
): Correspondencia | undefined {
  const marca = normalizar(veiculo.marca);
  const modelo = normalizar(veiculo.modelo);
  let melhor: Correspondencia | undefined;
  for (const categoria of catalogo.categorias) {
    if (categoria.tipo_veiculo !== veiculo.tipo) continue;
    if (veiculo.tipo === "caminhao") {
      return { categoria, anoMinimo: null, prioridade: 0 };
    }

    const marcas = catalogo.listas_de_veiculos[listaId]?.[categoria.id] ?? [];
    for (const item of marcas) {
      if (normalizar(item.marca) !== marca) continue;
      const pontos = prioridade(item, modelo);
      if (pontos === 0) continue;
      if (!melhor || pontos > melhor.prioridade ||
          (pontos === melhor.prioridade && categoria.desempate < melhor.categoria.desempate)) {
        melhor = { categoria, anoMinimo: item.ano_minimo, prioridade: pontos };
      }
    }
  }
  return melhor;
}
