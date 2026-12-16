import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { calcularCotacao, type Catalogo, type Cotacao, type ForaDaTabela, type EntradaCotacao, type RegistroCotacao } from "../domain/cotacao";
import { campo, centavos, Invalido, validarId, type Negociacao } from "./dados";
import type { contexto } from "./consultas";
import { gravarCotacao } from "../lib/supabase/emissao";
import { dataValida } from "../domain/cotacao/validacao";

type Contexto = Awaited<ReturnType<typeof contexto>>;
export type Retrato = RegistroCotacao & {
  cliente: { nome: string };
  vendedor: { nome: string; whatsapp: string };
  nome_base?: string;
  nome_categoria?: string | null;
};
export type Previa = {
  resultado: Cotacao | ForaDaTabela;
  pedido: string;
  versao: string;
  cliente: string;
  vendedor: string;
  whatsapp: string | null;
  nome_base: string;
  nome_categoria: string | null;
  adesoes: Record<string, number>;
};
export type Resposta = { previa?: Previa; erro?: string; aviso?: string; id?: string };

export function hojeBrasilia(agora = new Date()) {
  return agora.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

function ajustes(form: FormData, catalogo: Catalogo) {
  const adesoes: Record<string, number> = Object.create(null);
  const adicionais: Record<string, string[]> = Object.create(null);
  for (const plano of catalogo.planos) {
    const valor = campo(form, "adesao:" + plano.id);
    if (valor) adesoes[plano.id] = centavos(valor);
    adicionais[plano.id] = form.getAll("extra:" + plano.id).filter((v): v is string => typeof v === "string");
  }
  const cupom = campo(form, "cupom");
  return { adesoes, adicionais, plano: campo(form, "plano") || null, cupom_pct: cupom ? Number(cupom) : null };
}

// Chamado apenas depois de autenticar o vendedor e ler a negociação sob RLS.
// A comparação da versão é uma proteção contra dados desatualizados, nunca autorização.
export async function cotar({ vendedor, db }: Contexto, n: Negociacao, form: FormData, emitir = false): Promise<Resposta> {
  try {
    if (!vendedor.base_id || !vendedor.base) return { erro: "Base comercial indisponível." };
    const dataCotacao = campo(form, "data");
    if (!dataValida(dataCotacao)) return { erro: "Informe uma data de cotação válida." };
    if (dataCotacao > hojeBrasilia()) return { erro: "A data da cotação não pode ser futura." };
    const { data, error } = await db.rpc("catalogo_cotacao_versionado");
    const revisao = data?.versao_catalogo;
    if (error || !data?.catalogo || typeof revisao !== "string" ||
        !/^[1-9]\d{0,18}$/.test(revisao) || BigInt(revisao) > BigInt("9223372036854775807")) {
      return { erro: "Não foi possível consultar o catálogo. Tente novamente." };
    }
    const catalogo: Catalogo = data.catalogo;
    const entrada: EntradaCotacao = {
      ...n.veiculo, base: vendedor.base_id, data: dataCotacao, ...ajustes(form, catalogo),
    };
    const resultado = calcularCotacao(entrada, catalogo);
    if (resultado.status === "erro") return { erro: resultado.mensagem };
    const origem = {
      cliente_id: n.cliente.id, veiculo_id: n.veiculo.id, cliente: n.cliente.nome,
      vendedor: vendedor.nome, whatsapp: vendedor.whatsapp, base: vendedor.base.nome,
    };
    const pedido = emitir ? validarId(campo(form, "pedido")) : randomUUID();
    const versao = createHash("sha256")
      .update(JSON.stringify([pedido, n.id, vendedor.id, origem, resultado, catalogo])).digest("hex");
    const nome_categoria = catalogo.categorias.find(c => c.id === resultado.categoria)?.nome ?? null;
    const previa: Previa = {
      resultado, pedido, versao, cliente: origem.cliente, vendedor: origem.vendedor,
      whatsapp: origem.whatsapp, nome_base: origem.base, nome_categoria, adesoes: { ...entrada.adesoes },
    };
    if (!emitir) return { previa };
    if (campo(form, "versao") !== versao) {
      return { previa, aviso: "Os dados mudaram. Confira a nova prévia antes de confirmar a emissão." };
    }
    return await gravarCotacao(n.id, vendedor.id, {
      ...resultado, pedido, nome_categoria, _origem: origem, _versao_catalogo: revisao,
    });
  } catch (e) {
    if (e instanceof Invalido) return { erro: e.message };
    return { erro: emitir ? "Emissão não confirmada. Consulte o histórico." : "Não foi possível calcular a cotação." };
  }
}
