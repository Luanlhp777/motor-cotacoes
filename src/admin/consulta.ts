import "server-only";
import { redirect } from "next/navigation";
import { exigirAdministrador, ErroAcesso } from "../lib/auth/acesso";
import { criarClienteServidor } from "../lib/supabase/server";

export const modulos = {
  regionais:"Regionais", bases:"Bases", servicos:"Serviços", adicionais:"Adicionais",
  planos:"Planos", tabelas:"Tabelas de preços", usuarios:"Usuários",
};
export type Modulo = keyof typeof modulos;
export type Item = { id:string; nome:string };
type Regional = Item & { regionais_ufs:{uf:string}[] };
type Base = Item & { publico:string; bases_regionais:{regional_id:string}[] };
type Servico = Item & { tipo:string; descricao:string|null };
type Adicional = Item & { preco_centavos:number };
type Plano = Item & { tipo_veiculo:string; descricao:string|null; ordem:number;
  planos_regionais:{regional_id:string}[] };
type Usuario = Item & { papel:string; ativo:boolean; whatsapp:string|null; base_id:string|null };
type Tabela = Item & { regional_id:string; lista_id:string; vigente_de:string; vigente_ate:string|null;
  adesao_padrao_centavos:number };
export type Faixa = { id:string; tabela_id:string; categoria_id:string; fipe_de_centavos:number;
  fipe_ate_centavos:number; adesao_centavos:number|null; participacao_tipo:string;
  participacao_centavos:number|null; participacao_bps:number|null; cobra_rastreador:boolean;
  mensalidades:{plano_id:string;valor_centavos:number}[] };
type ServicoPlano = { servico_id:string; ordem:number; detalhe:string|null };
type ExtraPlano = { adicional_id:string; ordem:number; preco_centavos:number };

export async function consultar(modulo: Modulo, id: string, regional: string) {
  const admin = await exigirAdministrador().catch((e:unknown)=>{
    if (e instanceof ErroAcesso && e.status !== 503) redirect(e.status === 401 ? "/login" : "/");
    throw e;
  });
  const db = await criarClienteServidor();
  const precos = modulo === "tabelas";
  const composicao = modulo === "planos" && !!id && !!regional;
  async function linhas<T>(incluir:boolean, tabela:string, campos:string, ordem="id", filtro:Record<string,string>={}) {
    const itens:T[] = [];
    while (incluir) {
      const {data,error} = await db.from(tabela).select(campos).match(filtro).order(ordem)
        .range(itens.length,itens.length+249).returns<T[]>();
      if (error || !data) throw new Error("Falha ao ler as configurações.");
      itens.push(...data);
      if (data.length < 250) break;
    }
    return itens;
  }
  const [regionais,bases,servicos,adicionais,planos,tabelas,listas,categorias,faixas,usuarios,coberturas,ofertas] =
    await Promise.all([
      linhas<Regional>(["regionais","bases","planos","tabelas"].includes(modulo),"regionais","id,nome,regionais_ufs(uf)"),
      linhas<Base>(modulo==="bases" || modulo==="usuarios","bases","id,nome,publico,bases_regionais(regional_id)"),
      linhas<Servico>(modulo==="servicos" || composicao,"servicos","id,nome,tipo,descricao"),
      linhas<Adicional>(modulo==="adicionais" || composicao,"adicionais","id,nome,preco_centavos"),
      linhas<Plano>(modulo==="planos" || precos,"planos","id,nome,descricao,ordem,tipo_veiculo,planos_regionais(regional_id)"),
      linhas<Tabela>(precos,"tabelas","id,nome,regional_id,lista_id,vigente_de,vigente_ate,adesao_padrao_centavos"),
      linhas<{id:string}>(precos,"listas_de_veiculos","id"),
    linhas<Item & {tipo_veiculo:string}>(precos,"categorias","id,nome,tipo_veiculo"),
      linhas<Faixa>(precos,"faixas","id,tabela_id,categoria_id,fipe_de_centavos,fipe_ate_centavos,adesao_centavos,participacao_tipo,participacao_centavos,participacao_bps,cobra_rastreador,mensalidades(plano_id,valor_centavos)"),
      linhas<Usuario>(modulo==="usuarios","perfis","id,nome,papel,ativo,whatsapp,base_id"),
      linhas<ServicoPlano>(composicao,"planos_servicos","servico_id,ordem,detalhe","ordem",{plano_id:id,regional_id:regional}),
      linhas<ExtraPlano>(composicao,"planos_adicionais","adicional_id,ordem,preco_centavos","ordem",{plano_id:id,regional_id:regional}),
    ]);
  return {admin,regionais,bases,servicos,adicionais,planos,tabelas,listas,categorias,faixas,usuarios,coberturas,ofertas};
}
export type Dados = Awaited<ReturnType<typeof consultar>>;
