import Link from "next/link";
import { cadastros, carteira, contexto } from "../../comercial/consultas";
import { Lista } from "../comercial/listas";
import { Nova, Painel } from "../comercial/ui";

export default async function Negociacoes({ searchParams }: PageProps<"/negociacoes">) {
  const ctx = await contexto();
  const { aba } = await searchParams;
  const atual = aba === "clientes" || aba === "veiculos" ? aba : "negocios";
  const dados = atual === "negocios" ? await carteira(ctx) : await cadastros(ctx);
  return <Painel perfil={ctx.vendedor} atual="lista">
    <div className="cabecalho"><h1>Negociações</h1><Nova/></div>
    <nav className="abas" aria-label="Carteira">
      {Object.entries({ negocios: "Negociações", clientes: "Clientes", veiculos: "Veículos" }).map(([id, nome]) =>
        <Link key={id} href={"/negociacoes?aba=" + id} aria-current={atual === id ? "page" : undefined}>{nome}</Link>)}
    </nav>
    <Lista key={atual} aba={atual} {...dados}/>
  </Painel>;
}
