import "server-only";
import { createClient } from "@supabase/supabase-js";
import { validade, type PlanoCotado } from "../domain/cotacao";
import { dataValida } from "../domain/cotacao/validacao";
import type { contexto } from "./consultas";
import { hojeBrasilia, type Retrato } from "./cotador";

// Os tokens da tabela propostas são UUID v4 gerados por gen_random_uuid().
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type CotacaoPublica = {
  emitida_em: string;
  status: string; valida_ate: string; estado: string; validade: string;
  numero: number; data: string; cliente: string; vendedor: string; whatsapp: string;
  marca: string; modelo: string; ano: number | null; uf: string | null; fipe: number;
  participacao: number; bps: number | null; rastreador: boolean; planos: PlanoCotado[];
};
type Consulta = { status: string; revogada_em: string | null; cotacao: CotacaoPublica };

const campos = `
  status,revogada_em,cotacao:cotacoes!inner(
  status,emitida_em,valida_ate,estado:retrato->>status,validade:retrato->>valida_ate,
    numero:retrato->numero,data:retrato->>data,cliente:retrato->cliente->>nome,
    vendedor:retrato->vendedor->>nome,whatsapp:retrato->vendedor->>whatsapp,
    marca:retrato->veiculo->>marca,modelo:retrato->veiculo->>modelo,
    ano:retrato->veiculo->ano_modelo,uf:retrato->veiculo->>uf,
    fipe:retrato->veiculo->valor_fipe_centavos,participacao:retrato->participacao->valor_centavos,
    bps:retrato->participacao->bps,rastreador:retrato->cobra_rastreador,planos:retrato->planos
  )`;

function vigente(c: { data:string; valida_ate:string; emitida_em:string }) {
  if (!dataValida(c.data) || !dataValida(c.valida_ate) || typeof c.emitida_em !== "string") return false;
  const emissao = new Date(c.emitida_em);
  const hoje = hojeBrasilia();
  // Uma emissão originalmente pós-datada não se torna válida com a passagem dos dias.
  return Number.isFinite(emissao.getTime()) && c.data <= hojeBrasilia(emissao)
    && c.data <= hoje && c.valida_ate === validade(c.data) && hoje <= c.valida_ate;
}

function dinheiro(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("Valor inválido.");
  return n;
}

function texto(s: string) {
  if (typeof s !== "string" || !s.trim()) throw new Error("Texto inválido.");
  return s;
}

// Nenhum objeto do JSONB é repassado diretamente à página.
function apresentar(c: CotacaoPublica) {
  if (!/^\+[1-9]\d{7,14}$/.test(c.whatsapp) || !Array.isArray(c.planos) || !c.planos.length
    || !Number.isSafeInteger(c.numero) || !/^\d{4}-\d{2}-\d{2}$/.test(c.data)
    || (c.ano != null && !Number.isInteger(c.ano))) return null;
  return {
    numero: c.numero, data: c.data, validade: c.validade,
    cliente: texto(c.cliente), vendedor: texto(c.vendedor), whatsapp: c.whatsapp,
    marca: texto(c.marca), modelo: texto(c.modelo), ano: c.ano, uf: c.uf ? texto(c.uf) : null,
    fipe: dinheiro(c.fipe), participacao: dinheiro(c.participacao),
    bps: c.bps == null ? null : dinheiro(c.bps), rastreador: c.rastreador === true,
    planos: c.planos.map(p => ({
      nome: texto(p.nome), escolhido: p.selecionado === true,
      mensalidade: dinheiro(p.mensalidade_final_centavos), adesao: dinheiro(p.adesao_final_centavos),
      cupom: p.cupom_pct == null ? null : dinheiro(p.cupom_pct),
      servicos: p.servicos.map(texto),
      adicionais: p.adicionais.filter(a => a.marcado === true).map(a => ({
        nome: texto(a.nome), preco: dinheiro(a.preco_centavos),
      })),
    })),
  };
}

export type Proposta = NonNullable<ReturnType<typeof apresentar>>;

export async function buscarProposta(token: string): Promise<Proposta | null> {
  if (!uuid.test(token)) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.SUPABASE_SECRET_KEY;
  if (!url || !chave?.startsWith("sb_secret_")) return null;
  try {
    const db = createClient(url, chave, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, options) => fetch(input, { ...options, cache: "no-store" }) },
    });
    const { data, error } = await db.from("propostas").select(campos)
      .eq("token", token).eq("status", "ok").is("revogada_em", null)
      .eq("cotacao.status", "ok").gte("cotacao.valida_ate", hojeBrasilia())
      .maybeSingle<Consulta>();
    if (error || !data || data.status !== "ok" || data.revogada_em !== null) return null;
    const c = data.cotacao;
    if (!c || c.status !== "ok" || c.estado !== "ok" || c.validade !== c.valida_ate ||
        !vigente(c)) return null;
    return apresentar(c);
  } catch {
    // Não registrar o token, a URL da consulta ou o conteúdo comercial.
    return null;
  }
}

export function origemPublica(): string | null {
  const vercel = process.env.VERCEL_ENV === "production"
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
    : process.env.VERCEL_URL;
  const origem = process.env.APP_ORIGIN || (vercel ? "https://" + vercel :
    process.env.NODE_ENV !== "production" ? "http://localhost:" + (process.env.PORT || "3000") : "");
  try {
    const url = new URL(origem);
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    const local = ["localhost","127.0.0.1","[::1]"].includes(url.hostname);
    return url.protocol === "https:" || (local && url.protocol === "http:") ? url.origin : null;
  } catch { return null; }
}

// Apenas o detalhe privado chama esta função após a leitura da cotação sob RLS.
export async function linkParaVendedor(
  { db, vendedor }: Awaited<ReturnType<typeof contexto>>, id: string, r: Retrato,
): Promise<string | null> {
  if (vendedor.papel !== "vendedor" || !vendedor.ativo || r.cotado_por !== vendedor.id ||
      r.status !== "ok" || !vigente(r)) return null;
  const origem = origemPublica();
  if (!origem) return null;
  const { data, error } = await db.from("propostas").select("token,status,revogada_em")
    .eq("cotacao_id", id).eq("vendedor_id", vendedor.id).eq("status", "ok")
    .is("revogada_em", null).maybeSingle<{token: string; status: string; revogada_em: string | null}>();
  if (error || !data || data.status !== "ok" || data.revogada_em !== null || !uuid.test(data.token)) return null;
  return origem + "/proposta/" + data.token;
}
