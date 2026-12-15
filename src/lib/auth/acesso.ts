import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { criarClienteServidor } from "../supabase/server";

export type Papel = "administrador" | "vendedor";

export interface Perfil {
  id: string;
  nome: string;
  papel: Papel;
  ativo: true;
  base_id: string | null;
  whatsapp: string | null;
  base: { nome: string } | null;
}

export class ErroAcesso extends Error {
  constructor(readonly status: 401 | 403 | 503) {
    super(status === 401 ? "Entre para continuar."
      : status === 403 ? "Acesso não autorizado. Consulte o administrador."
      : "Não foi possível verificar seu acesso. Tente novamente.");
  }
}

export async function verificarPerfil(cliente: SupabaseClient): Promise<Perfil> {
  try {
    const { data, error } = await cliente.auth.getUser();
    if (error && error.status && error.status >= 500) throw new ErroAcesso(503);
    if (error || !data.user?.id || data.user.is_anonymous) throw new ErroAcesso(401);

    const { data: perfil, error: falha } = await cliente.from("perfis")
      .select("id,nome,papel,ativo,base_id,whatsapp,base:bases(nome)")
      .eq("id", data.user.id)
      .maybeSingle<Perfil>();

    if (falha) throw new ErroAcesso(503);
    if (!perfil || perfil.id !== data.user.id || perfil.ativo !== true ||
        !perfil.nome.trim() || !["administrador", "vendedor"].includes(perfil.papel) ||
        (perfil.papel === "vendedor" && (!perfil.base_id || !perfil.base?.nome || !perfil.whatsapp))) {
      throw new ErroAcesso(403);
    }
    return perfil;
  } catch (erro) {
    if (erro instanceof ErroAcesso) throw erro;
    throw new ErroAcesso(503);
  }
}

// Chamadas no servidor, sem receber identidade ou papel do formulário.
export async function exigirUsuario(): Promise<Perfil> {
  return verificarPerfil(await criarClienteServidor());
}

async function exigirPapel(papel: Papel): Promise<Perfil> {
  const perfil = await exigirUsuario();
  if (perfil.papel !== papel) throw new ErroAcesso(403);
  return perfil;
}

export const exigirAdministrador = () => exigirPapel("administrador");
export const exigirVendedor = () => exigirPapel("vendedor");
