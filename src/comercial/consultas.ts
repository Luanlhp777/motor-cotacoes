import "server-only";
import { notFound, redirect } from "next/navigation";
import { exigirVendedor, ErroAcesso } from "../lib/auth/acesso";
import { criarClienteServidor } from "../lib/supabase/server";
import { validarId, type Cliente, type Veiculo, type Etapa, type Negociacao } from "./dados";

export async function contexto() {
  const vendedor = await exigirVendedor().catch((e: unknown) => {
    if (e instanceof ErroAcesso) redirect(e.status === 403 ? "/" : "/login");
    throw e;
  });
  return { vendedor, db: await criarClienteServidor() };
}

type Contexto = Awaited<ReturnType<typeof contexto>>;

async function todas<T>(pagina: (inicio: number, fim: number) =>
  PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const linhas: T[] = [];
  while (true) {
    const { data, error } = await pagina(linhas.length, linhas.length + 499);
    if (error || !data) throw new Error("Não foi possível consultar a carteira.");
    linhas.push(...data);
    if (data.length < 500) return linhas;
  }
}

export async function lerEtapas({ db }: Contexto): Promise<Etapa[]> {
  const { data, error } = await db.from("etapas_funil").select("id,nome,ordem,desfecho").order("ordem");
  if (error || !data?.length) throw new Error("Funil indisponível.");
  return data;
}

const cliente = "id,nome,celular,email";
const veiculo = "id,cliente_id,placa,tipo,marca,modelo,ano_modelo,valor_fipe_centavos,uf";

export async function cadastros({ vendedor, db }: Contexto) {
  const [clientes, veiculos] = await Promise.all([
    todas<Cliente>((de, ate) => db.from("clientes").select(cliente).eq("vendedor_id", vendedor.id)
      .order("nome").order("id").range(de, ate)),
    todas<Veiculo>((de, ate) => db.from("veiculos").select(veiculo).eq("vendedor_id", vendedor.id)
      .order("placa").order("id").range(de, ate)),
  ]);
  return { clientes, veiculos };
}

// A FK para clientes passa por veiculos e inclui o vendedor em ambos os vínculos.
type Linha = Omit<Negociacao, "cliente" | "veiculo"> & { veiculo: Veiculo & { cliente: Cliente } };
function consulta({ db, vendedor }: Contexto) {
  return db.from("negociacoes")
    .select(`id,criada_em,etapa_id,veiculo:veiculos!inner(${veiculo},cliente:clientes!inner(${cliente}))`)
    .eq("vendedor_id", vendedor.id);
}

function apresentar({ veiculo: { cliente, ...veiculo }, ...resto }: Linha): Negociacao {
  return { ...resto, cliente, veiculo };
}

export async function carteira(ctx: Contexto) {
  const [etapas, linhas] = await Promise.all([
    lerEtapas(ctx),
    todas<Linha>((de, ate) => consulta(ctx).order("criada_em", { ascending: false })
      .order("id").range(de, ate).returns<Linha[]>()),
  ]);
  return { etapas, negocios: linhas.map(apresentar) };
}

export async function detalhe(ctx: Contexto, id: string) {
  try { validarId(id); } catch { notFound(); }
  const { data, error } = await consulta(ctx).eq("id", id).maybeSingle<Linha>();
  if (error) throw new Error("Não foi possível abrir a negociação.");
  if (!data) notFound();
  return apresentar(data);
}
