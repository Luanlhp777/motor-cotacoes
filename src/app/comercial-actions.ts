"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { exigirVendedor, ErroAcesso } from "../lib/auth/acesso";
import { criarClienteServidor } from "../lib/supabase/server";
import { campo, etapas, Invalido, lerCliente, lerVeiculo, prepararNegociacao, validarId } from "../comercial/dados";

export type Estado = { erro?: string; sucesso?: string };

function falha(erro: unknown): Estado {
  if (erro instanceof Invalido || erro instanceof ErroAcesso) return { erro: erro.message };
  return { erro: "Não foi possível salvar. Confira o acesso e tente novamente." };
}

export async function criarNegociacao(_: Estado, form: FormData): Promise<Estado> {
  let destino: string;
  try {
    await exigirVendedor();
    const entradas = prepararNegociacao(form);
    const db = await criarClienteServidor();
    const { data, error } = await db.rpc("criar_negociacao", entradas);
    if (error || !data) throw error;
    destino = "/negociacoes/" + validarId(data);
  } catch (e) { return falha(e); }
  revalidatePath("/", "layout");
  redirect(destino);
}

export async function salvarCadastro(_: Estado, form: FormData): Promise<Estado> {
  try {
    const vendedor = await exigirVendedor();
    const db = await criarClienteServidor();
    const tipo = campo(form, "cadastro");
    const id = campo(form, "id");
    if (id) validarId(id);
    if (tipo !== "clientes" && tipo !== "veiculos") throw new Invalido("Cadastro inválido.");
    const dados = tipo === "clientes" ? lerCliente(form) : lerVeiculo(form);
    const tabela = db.from(tipo);
    const consulta = id
      ? tabela.update(dados).eq("vendedor_id", vendedor.id).eq("id", id)
      : tabela.insert({
        ...dados, // O banco atribui o responsável com auth.uid().
        ...(tipo === "veiculos" ? { cliente_id: validarId(campo(form, "cliente_id")) } : {}),
      });
    const { error, data } = await consulta.select("id").single();
    if (error || !data) throw error;
  } catch (e) { return falha(e); }
  revalidatePath("/", "layout");
  return { sucesso: "Cadastro salvo." };
}

export async function moverEtapa(_: Estado, form: FormData): Promise<Estado> {
  try {
    const vendedor = await exigirVendedor();
    const id = validarId(campo(form, "id"));
    const etapa = campo(form, "etapa");
    if (!etapas.includes(etapa)) throw new Invalido("Etapa inválida.");
    const db = await criarClienteServidor();
    const { data, error } = await db.from("negociacoes").update({ etapa_id: etapa })
      .eq("vendedor_id", vendedor.id).eq("id", id).select("id").single();
    if (error || !data) throw error;
  } catch (e) { return falha(e); }
  revalidatePath("/", "layout");
  return { sucesso: "Etapa atualizada." };
}
