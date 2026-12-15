import Link from "next/link";
import { carteira, contexto } from "../../comercial/consultas";
import { Icone, Nova, Painel, Resumo, Selo, Vazio } from "./ui";

export async function InicioComercial() {
  const ctx = await contexto();
  const { negocios, etapas } = await carteira(ctx);
  const hoje = new Date();
  const dia = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
  const grupos = etapas.map(e => ({ ...e, total: negocios.filter(n => n.etapa_id === e.id).length }));
  const indicadores = [
    ["tempo", "Em aberto", grupos.filter(g => !g.desfecho).reduce((s,g) => s + g.total, 0)],
    ["nova", "Criadas hoje", negocios.filter(n => dia.format(new Date(n.criada_em)) === dia.format(hoje)).length],
    ["venda", "Vendas", grupos.filter(g => g.desfecho === "venda").reduce((s,g) => s + g.total, 0)],
    ["lista", "Total de negociações", negocios.length],
  ] as const;
  return <Painel perfil={ctx.vendedor} atual="inicio">
    <section className="boas-vindas">
      <p>{hoje.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Sao_Paulo" })}</p>
      <h1>Olá, {ctx.vendedor.nome.split(" ")[0]}!</h1>
      <Nova/>
    </section>
    <section aria-label="Indicadores da carteira" className="indicadores">
      {indicadores.map(([icone, nome, total]) => <div className="caixa" key={nome}>
        <span className="simbolo"><Icone nome={icone}/></span><span>{nome}</span><b>{total}</b>
      </div>)}
    </section>
    <div className="visao">
      <section className="caixa"><div className="titulo"><h2>Negociações recentes</h2><Link href="/negociacoes">Ver todas</Link></div>
        {negocios.length ? negocios.slice(0, 5).map(n => <Resumo key={n.id} negocio={n} etapa={etapas.find(e => e.id === n.etapa_id)}/>)
          : <Vazio texto="Crie uma negociação para começar a acompanhar sua carteira."/>}
      </section>
      <section className="caixa"><div className="titulo"><h2>Meu funil</h2><Link href="/funil">Abrir funil</Link></div>
        {grupos.map(g => <div key={g.id} className="grupo"><Selo etapa={g}/>
          <div><span style={{ width: (negocios.length ? g.total * 100 / negocios.length : 0) + "%" }}/></div>
          <strong>{g.total}</strong>
        </div>)}
      </section>
    </div>
  </Painel>;
}
