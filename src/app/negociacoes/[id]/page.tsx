import Link from "next/link";
import { contexto, detalhe, lerEtapas } from "../../../comercial/consultas";
import { reais, tipos } from "../../../comercial/dados";
import { Cadastro, Mover } from "../../comercial/formularios";
import { Painel, Selo } from "../../comercial/ui";

export default async function Detalhes({ params }: PageProps<"/negociacoes/[id]">) {
  const ctx = await contexto();
  const { id } = await params;
  const [n, etapas] = await Promise.all([detalhe(ctx, id), lerEtapas(ctx)]);
  const etapa = etapas.find(e => e.id === n.etapa_id);
  const v = n.veiculo;
  return <Painel atual="lista" perfil={ctx.vendedor}>
    <div className="estreito">
      <Link className="link" href="/negociacoes">← Negociações</Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>{n.cliente.nome}</h1>
        <Link className="botao" href={"/negociacoes/" + id + "/cotar"}>Cotar</Link>
      </div>
      <Link className="link" href={"/cotacoes?negociacao=" + id}>Ver cotações desta negociação →</Link>
      <p className="subtitulo">Criada em {new Date(n.criada_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} · {ctx.vendedor.nome}</p>
      <section className="caixa secao">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2>Etapa atual</h2>{etapa && <Selo etapa={etapa}/>}</div>
        <Mover id={id} atual={n.etapa_id} etapas={etapas}/>
      </section>
      <section className="caixa secao">
        <h2>Cliente</h2><p>{n.cliente.nome} · {n.cliente.celular} · {n.cliente.email}</p>
        <details><summary>Editar cliente</summary><Cadastro tipo="clientes" cliente={n.cliente}/></details>
      </section>
      <section className="caixa secao">
        <h2>Veículo</h2>
        <strong>{v.placa} · {v.marca} {v.modelo}</strong>
        <p>{tipos[v.tipo]} · {v.ano_modelo ?? "Ano não informado"} · {v.uf ?? "UF não informada"} · FIPE R$ {reais(v.valor_fipe_centavos)}</p>
        <details><summary>Editar veículo</summary><Cadastro tipo="veiculos" veiculo={v}/></details>
      </section>
    </div>
  </Painel>;
}
