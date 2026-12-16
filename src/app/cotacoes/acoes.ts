"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { contexto, detalhe } from "../../comercial/consultas";
import { cotar, type Resposta } from "../../comercial/cotador";

export async function processar(id: string, form: FormData): Promise<Resposta> {
  const ctx = await contexto();
  const negocio = await detalhe(ctx, id);
  const resposta = await cotar(ctx, negocio, form, form.get("acao") === "emitir");
  if (!resposta.id) return resposta;
  revalidatePath("/cotacoes");
  redirect("/cotacoes/" + resposta.id);
}
