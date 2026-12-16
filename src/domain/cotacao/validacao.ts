import type { CodigoErro, EntradaCotacao, ErroCotacao } from "./tipos";
import { normalizar } from "./veiculo";

export function erro(codigo: CodigoErro, mensagem: string): ErroCotacao {
  return { status: "erro", codigo, mensagem };
}

export function inteiro(valor: number): boolean {
  return Number.isSafeInteger(valor) && valor >= 0;
}

export function dataValida(data: string): boolean {
  if (typeof data !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(data) || data.startsWith("0000")) return false;
  const dia = new Date(data + "T00:00:00Z");
  return Number.isFinite(dia.getTime()) && dia.toISOString().slice(0, 10) === data;
}

function mapaValido<T>(mapa: Record<string, T>, validar: (v: T) => boolean): boolean {
  return mapa !== null && typeof mapa === "object" && !Array.isArray(mapa)
    && Object.values(mapa).every(validar);
}

export function entradaValida(e: EntradaCotacao): boolean {
  return !!e && dataValida(e.data)
    && typeof e.base === "string" && !!e.base.trim()
    && (e.uf == null || typeof e.uf === "string")
    && (e.placa === undefined || typeof e.placa === "string")
    && ["carro", "moto", "caminhao"].includes(e.tipo)
    && typeof e.marca === "string" && !!normalizar(e.marca)
    && typeof e.modelo === "string" && !!normalizar(e.modelo)
    && inteiro(e.valor_fipe_centavos)
    && (e.ano_modelo == null || (inteiro(e.ano_modelo) && e.ano_modelo > 0))
    && (e.plano == null || typeof e.plano === "string")
    && (e.cupom_pct == null || [5, 10, 15].includes(e.cupom_pct))
    && (e.adesoes === undefined || mapaValido(e.adesoes, inteiro))
    && (e.adicionais === undefined || mapaValido(e.adicionais,
      ids => Array.isArray(ids) && ids.every(id => typeof id === "string")));
}
