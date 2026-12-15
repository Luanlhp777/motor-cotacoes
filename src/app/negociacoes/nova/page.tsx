import Link from "next/link";
import { cadastros, contexto } from "../../../comercial/consultas";
import { FormNegociacao } from "../../comercial/formularios";
import { Painel } from "../../comercial/ui";

export default async function NovaNegociacao({ searchParams }: PageProps<"/negociacoes/nova">) {
  const ctx = await contexto();
  const registros = await cadastros(ctx);
  const params = await searchParams;
  const inicial = registros.clientes.find(c => c.id === params.cliente)?.id ?? "";
  const selecionado = registros.veiculos.find(v => v.id === params.veiculo && v.cliente_id === inicial);
  return <Painel atual="nova" perfil={ctx.vendedor}>
    <div className="estreito">
      <Link className="link" href="/negociacoes">← Negociações</Link>
      <h1>Nova negociação</h1>
      <p className="subtitulo">A negociação começa em Novo lead · {ctx.vendedor.base?.nome}</p>
      <FormNegociacao {...registros} inicial={inicial} placaInicial={selecionado?.id ?? ""}/>
    </div>
  </Painel>;
}
