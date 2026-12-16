"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { exigirAdministrador, ErroAcesso } from "../../lib/auth/acesso";
import { criarClienteServidor } from "../../lib/supabase/server";
import { configuracaoSupabase } from "../../lib/supabase/config";
import { campo, Invalido } from "../../comercial/dados";
import { configuracao, perfil } from "../../admin/validacao";

type Resposta = { erro: string } | { id: string };

function falha(codigo?: string): Resposta {
  switch (codigo) {
    case "40001": case "40P01": case "55P03": case "P3003":
      return {erro:"Não foi possível atualizar o catálogo. Atualize os dados antes de tentar novamente."};
    case "P3002": return {erro:"O tipo do plano deve corresponder ao da categoria em todas as mensalidades vinculadas."};
    case "42501": return {erro:"Acesso negado. Preserve o próprio acesso e o último administrador ativo."};
    case "23P01": return {erro:"Já existe uma faixa que inclui parte desses valores para a categoria."};
    case "23505": return {erro:"Registro duplicado. Confira a vigência ou a ordem dos itens."};
    case "23503": case "P0002": return {erro:"Vínculo indisponível. Atualize os dados."};
    default: return {erro:"Não foi possível confirmar a gravação. Confira os dados antes de repetir."};
  }
}

// Função privada do módulo de servidor. Só é chamada após validar o administrador.
async function criarConta(form: FormData) {
  const email = campo(form,"email");
  const password = form.get("senha");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
      typeof password !== "string" || password.trim().length < 12 || password.length > 128) {
    throw new Invalido("Confira o e-mail e a senha de 12 a 128 caracteres.");
  }
  const chave = process.env.SUPABASE_SECRET_KEY;
  if (!chave?.startsWith("sb_secret_")) throw new Invalido("Provisionamento indisponível no servidor.");
  const cliente = createClient(configuracaoSupabase().url, chave, {
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  });
  const { data, error } = await cliente.auth.admin.createUser({email,password,email_confirm:true});
  if (error || !data.user?.id) throw new Invalido("Conta não confirmada. Confira o e-mail, a senha e o cadastro no Auth.");
  return data.user.id;
}

export async function salvar(form: FormData): Promise<Resposta> {
  let criada = false;
  try {
    const admin = await exigirAdministrador();
    const db = await criarClienteServidor();
    const modulo = campo(form,"modulo");
    let id = campo(form,"id");
    if (modulo === "usuarios") {
      const dados = perfil(form,admin.id);
      if (!id) {
        if (dados.base_id) {
          const base = await db.from("bases").select("id").eq("id",dados.base_id).maybeSingle();
          if (base.error || base.data?.id !== dados.base_id) return {erro:"Base indisponível. Atualize a seleção."};
        }
        id = await criarConta(form);
        criada = true;
      }
      const tabela = db.from("perfis");
      const operacao = criada ? tabela.insert({...dados,id}) : tabela.update(dados).eq("id",id);
      const { data,error } = await operacao.select("id").single();
      if (error || data?.id !== id.toLowerCase()) {
        if (criada) throw new Error();
        return falha(error?.code);
      }
    } else {
      const {data,error} = await db.rpc("salvar_configuracao",{
        p_modulo:modulo,p_dados:configuracao(modulo,form),
      });
      if (error || typeof data !== "string" || !data) return falha(error?.code);
      id = data;
    }
    revalidatePath("/admin");
    return {id};
  } catch (e) {
    if (criada) return {erro:"Conta criada no Auth, vínculo não confirmado. Confira o perfil no Supabase antes de prosseguir."};
    if (e instanceof ErroAcesso || e instanceof Invalido) return {erro:e.message};
    return falha();
  }
}
