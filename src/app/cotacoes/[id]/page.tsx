import Link from "next/link";
import { notFound } from "next/navigation";
import { contexto } from "../../../comercial/consultas";
import { validarId } from "../../../comercial/dados";
import type { Retrato } from "../../../comercial/cotador";
import { Painel } from "../../comercial/ui";
import { Resultado } from "../resultado";
import { linkParaVendedor } from "../../../comercial/proposta";
import { Compartilhar } from "../compartilhar";

export default async function Emitida({ params }: PageProps<"/cotacoes/[id]">) {
  const ctx = await contexto();
  const { id } = await params;
  try { validarId(id); } catch { notFound(); }
  const { data, error } = await ctx.db.from("cotacoes").select("negociacao_id,retrato")
    .eq("vendedor_id", ctx.vendedor.id).eq("id", id)
    .maybeSingle<{ negociacao_id: string; retrato: Retrato }>();
  if (error) throw new Error("Histórico indisponível.");
  if (!data) notFound();
  const r = data.retrato;
  const link = await linkParaVendedor(ctx, id, r);
  return <Painel perfil={ctx.vendedor} atual="cotacoes">
    <Link href="/cotacoes" className="link">← Cotações emitidas</Link>
    <div className="cabecalho mt-4">
      <h1>Cotação #{r.numero} · {r.cliente.nome}</h1>
      <Link href={"/negociacoes/" + data.negociacao_id} className="link">Abrir negociação →</Link>
    </div>
    <p className="subtitulo">Emitida em {new Date(r.emitida_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
      {" por "}{r.vendedor.nome} · {r.vendedor.whatsapp} · {r.nome_base ?? r.base}</p>
    {link && <Compartilhar url={link} numero={r.numero}/>}
    <Resultado resultado={r} categoria={r.nome_categoria}/>
  </Painel>;
}
