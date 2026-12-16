import Link from "next/link";
import { notFound } from "next/navigation";
import { contexto } from "../../comercial/consultas";
import { validarId } from "../../comercial/dados";
import { Painel, Vazio } from "../comercial/ui";
import { dataBR } from "./resultado";

type Linha = { id: string; numero: string; data: string; cliente: string; placa: string; modelo: string; status: string };

export default async function Historico({ searchParams }: PageProps<"/cotacoes">) {
  const ctx = await contexto();
  const { negociacao, pagina } = await searchParams;
  const numero = Number(pagina ?? 1);
  if (!Number.isSafeInteger(numero) || numero < 1 || numero > 1000000) notFound();
  const inicio = (numero - 1) * 20;
  let consulta = ctx.db.from("cotacoes")
    .select("id,numero:retrato->>numero,data:retrato->>data,cliente:retrato->cliente->>nome,placa:retrato->veiculo->>placa,modelo:retrato->veiculo->>modelo,status:retrato->>status")
    .eq("vendedor_id", ctx.vendedor.id);
  if (negociacao !== undefined) {
    if (typeof negociacao !== "string") notFound();
    try { validarId(negociacao); } catch { notFound(); }
    consulta = consulta.eq("negociacao_id", negociacao);
  }
  const { data, error } = await consulta.order("emitida_em", { ascending: false }).order("id")
    .range(inicio, inicio + 20).returns<Linha[]>();
  if (error || !data) throw new Error("Histórico indisponível.");
  const url = "/cotacoes?" + (negociacao ? "negociacao=" + negociacao + "&" : "") + "pagina=";
  return <Painel perfil={ctx.vendedor} atual="cotacoes">
    <div className="cabecalho">
      <h1>{negociacao ? "Cotações da negociação" : "Cotações emitidas"}</h1>
      <Link className="link" href={negociacao ? "/negociacoes/" + negociacao : "/negociacoes"}>
        {negociacao ? "Voltar à negociação" : "Abrir negociações"} →
      </Link>
    </div>
    <div className="caixa">
      {data.length === 0 && <Vazio texto="Nenhuma cotação nesta página."/>}
      {data.slice(0,20).map(c => <Link className="linha" key={c.id} href={"/cotacoes/" + c.id}>
        <strong className="text-blue-700">#{c.numero}</strong>
        <span className="min-w-0 flex-1"><strong className="block truncate">{c.cliente}</strong>
          <small className="block truncate">{dataBR(c.data)} · {c.placa} · {c.modelo}</small>
        </span>
        <span className="selo" data-etapa={c.status === "ok" ? "venda" : "em_negociacao"}>
          {c.status === "ok" ? "Com planos" : "Fora da tabela"}
        </span>
      </Link>)}
    </div>
    <div className="cabecalho mt-5">
      {numero > 1 && <Link className="link" href={url + (numero - 1)}>← Anterior</Link>}
      {data.length > 20 && <Link className="link" href={url + (numero + 1)}>Próxima →</Link>}
    </div>
  </Painel>;
}
