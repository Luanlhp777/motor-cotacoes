"use server";

import { redirect } from "next/navigation";
import { ErroAcesso, verificarPerfil } from "../lib/auth/acesso";
import { criarClienteServidor } from "../lib/supabase/server";

export async function entrar(_: string, form: FormData): Promise<string> {
  const campoEmail = form.get("email");
  const senha = form.get("senha");
  const email = typeof campoEmail === "string" ? campoEmail.trim() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return "Digite um e-mail válido.";
  }
  if (typeof senha !== "string" || !senha) return "Digite sua senha.";

  try {
    const cliente = await criarClienteServidor("escrita");
    const { error } = await cliente.auth.signInWithPassword({ email, password: senha });
    if (error) {
      if (error.status === 429) return "Muitas tentativas. Aguarde alguns minutos e tente novamente.";
      if (error.status === 400 || error.status === 401 || error.status === 422) {
        return "E-mail ou senha inválidos.";
      }
      return "Não foi possível entrar. Tente novamente.";
    }
    try {
      await verificarPerfil(cliente);
    } catch (erro) {
      await cliente.auth.signOut({ scope: "local" });
      return erro instanceof ErroAcesso ? erro.message : "Não foi possível verificar seu acesso.";
    }
  } catch {
    return "Serviço de acesso indisponível. Tente novamente.";
  }
  redirect("/");
}

export async function sair(): Promise<string> {
  const mensagem = "Não foi possível sair. Tente novamente.";
  try {
    const cliente = await criarClienteServidor("escrita");
    const { error } = await cliente.auth.signOut({ scope: "local" });
    if (error) return mensagem;
  } catch {
    return mensagem;
  }
  redirect("/login");
}
