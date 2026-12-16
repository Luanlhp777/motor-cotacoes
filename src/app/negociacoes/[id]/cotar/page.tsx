import Link from "next/link";
import { contexto, detalhe } from "../../../../comercial/consultas";
import { cotar, hojeBrasilia } from "../../../../comercial/cotador";
import { Painel } from "../../../comercial/ui";
import { Simulador } from "../../../cotacoes/simulador";

export default async function Cotar({ params }: PageProps<"/negociacoes/[id]/cotar">) {
  const ctx = await contexto();
  const { id } = await params;
  const n = await detalhe(ctx, id);
  const data = hojeBrasilia();
  const form = new FormData();
  form.set("data", data);
  const inicial = await cotar(ctx, n, form);
  return <Painel perfil={ctx.vendedor} atual="cotacoes">
    <Link className="link" href={"/negociacoes/" + id}>← Voltar à negociação</Link>
    <div className="cabecalho mt-4"><h1>Simular cotação</h1></div>
    <Simulador key={id} id={id} data={data} inicial={inicial}/>
  </Painel>;
}
