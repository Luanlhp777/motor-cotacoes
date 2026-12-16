import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { reais } from "../../../comercial/dados";
import { buscarProposta, type Proposta } from "../../../comercial/proposta";
import { Marca } from "../../marca";
import "./documento.css";

export const metadata: Metadata = {
  title: "Proposta de proteção veicular | KartFlux",
  description: "Proposta demonstrativa de proteção veicular.",
  robots: { index: false, follow: false, noarchive: true, nosnippet: true },
  referrer: "no-referrer",
};

function dataBR(data: string) {
  return data.split("-").reverse().join("/");
}

function Telefone({ numero }: { numero: string }) {
  return numero.replace(/^\+55(\d{2})(\d{4,5})(\d{4})$/, "+55 ($1) $2-$3");
}

function Servicos({ itens }: { itens: string[] }) {
  return <ul>{itens.map((s, i) => <li key={i}>
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
      <path d="m3 8 3.2 3.1 6.7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
    {s}
  </li>)}</ul>;
}

function Plano({ plano: p }: { plano: Proposta["planos"][number] }) {
  const restantes = p.servicos.length - 5;
  return <article data-escolhido={p.escolhido}>
    <header><h3>{p.nome}</h3>{p.escolhido && <span>✓ Escolhido</span>}</header>
    <div className="mensal"><strong>R$ {reais(p.mensalidade)}</strong> / mês</div>
    <div className="adesao">Adesão única <b>R$ {reais(p.adesao)}</b></div>
    {p.cupom && <p className="desconto">Desconto de {p.cupom}% já aplicado</p>}
    <h4>Serviços e coberturas</h4>
    <Servicos itens={p.servicos.slice(0, 5)}/>
    {restantes > 0 && <details>
      <summary>Mais {restantes} {restantes === 1 ? "serviço" : "serviços"}</summary>
      <Servicos itens={p.servicos.slice(5)}/>
    </details>}
    {p.adicionais.length > 0 && <div className="extras">
      <h4>Adicionais na mensalidade</h4>
      {p.adicionais.map((a, i) => <p key={i}><span>{a.nome}</span><b>R$ {reais(a.preco)}</b></p>)}
    </div>}
  </article>;
}

export default async function PropostaPublica({ params }: PageProps<"/proposta/[token]">) {
  await connection();
  const p = await buscarProposta((await params).token);
  if (!p) notFound();
  const numero = String(p.numero).padStart(6, "0");
  const mensagem = "Olá! Gostaria de conversar sobre a proposta nº " + numero + " de proteção veicular.";
  const contato = "https://wa.me/" + p.whatsapp.slice(1) + "?text=" + encodeURIComponent(mensagem);
  return <main className="proposta-publica">
    <div className="documento">
      <header className="marca-proposta">
        <Marca/>
        <div><strong>Proposta nº {numero}</strong><span>Data da cotação {dataBR(p.data)}</span></div>
      </header>
      <section className="capa">
        <div><h1>Proteção veicular</h1>
          <p>Proposta para <strong>{p.cliente}</strong></p>
          <span>Válida até {dataBR(p.validade)}</span>
        </div>
      </section>
      <dl className="bem">
        <div><dt>Veículo</dt><dd>{p.marca} {p.modelo}</dd></div>
        <div><dt>Ano-modelo</dt><dd>{p.ano ?? "Não informado"}</dd></div>
        <div><dt>UF de circulação</dt><dd>{p.uf ?? "Não informada"}</dd></div>
        <div><dt>Valor FIPE</dt><dd>R$ {reais(p.fipe)}</dd></div>
      </dl>
      <section className="oferta">
        <h2>{p.planos.length > 1 ? "Compare os planos" : "Plano disponível"}</h2>
        <div className="opcoes">
          {p.planos.map((plano,i) => <Plano key={i} plano={plano}/>)}
        </div>
      </section>
      <dl className="condicao">
        <div><dt>Participação em caso de evento</dt>
          <dd>R$ {reais(p.participacao)} <span>{p.bps === null ? "Valor fixo" : reais(p.bps) + "% da FIPE"}</span></dd>
        </div>
        <div><dt>Rastreador</dt><dd>{p.rastreador ? "Obrigatório" : "Dispensado"}</dd></div>
      </dl>
      <footer>
        <div><span>Seu atendimento</span><strong>{p.vendedor}</strong><Telefone numero={p.whatsapp}/></div>
        <a href={contato} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 17a9.5 9.5 0 1 1 3.1 3L2 22z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/>
            <path d="M8.1 6.7c.5-.3 1-.2 1.3.4l1.1 2.4c.2.4-.2.9-1 1.7a8.4 8.4 0 0 0 3.6 3.3l1.2-1.4c.3-.3.6-.3 1-.1l2.3 1.1c.4.3.3.8.2 1.2-.5 1.6-2.1 2.3-3.6 1.9-3.9-1-7.5-4.6-7.8-7.6-.1-1 .6-2.4 1.7-2.9" fill="currentColor"/>
          </svg>
          Conversar pelo WhatsApp
        </a>
      </footer>
      <p className="demonstracao">KartFlux · Plataforma demonstrativa de cotações veiculares</p>
    </div>
  </main>;
}
