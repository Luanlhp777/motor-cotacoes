import Link from "next/link";
import { carteira, contexto } from "../../comercial/consultas";
import { Mover } from "../comercial/formularios";
import { Nova, Painel, Selo } from "../comercial/ui";

export default async function Funil() {
  const ctx = await contexto();
  const { negocios, etapas } = await carteira(ctx);
  return <Painel perfil={ctx.vendedor} atual="funil">
    <div className="cabecalho"><h1>Funil comercial</h1><Nova/></div>
    <div className="funil">
      {etapas.map(e => {
        const itens = negocios.filter(n => n.etapa_id === e.id);
        return <section key={e.id} aria-label={e.nome}>
          <h2><Selo etapa={e}/><span>{itens.length}</span></h2>
          {itens.length === 0 && <p className="text-center text-sm text-slate-500">Nenhuma negociação</p>}
          {itens.map(n => <article key={n.id} className="caixa">
            <Link href={"/negociacoes/" + n.id}>
              <strong>{n.cliente.nome}</strong>
              <p>{n.veiculo.marca} {n.veiculo.modelo}</p><small>{n.veiculo.placa}</small>
            </Link>
            <Mover id={n.id} atual={e.id} etapas={etapas}/>
          </article>)}
        </section>;
      })}
    </div>
  </Painel>;
}
