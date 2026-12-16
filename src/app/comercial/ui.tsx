import Link from "next/link";
import type { ReactNode } from "react";
import type { Perfil } from "../../lib/auth/acesso";
import type { Etapa, Negociacao } from "../../comercial/dados";
import { Marca } from "../marca";
import { BotaoSair } from "../botao-sair";

const caminhos = {
  inicio: "M3 10 12 3l9 7v11h-6v-7H9v7H3Z",
  lista: "M4 6h2m4 0h10M4 12h2m4 0h10M4 18h2m4 0h10",
  funil: "M3 4h18v4l-7 7v5l-4 2v-7L3 8Z",
  cotacoes: "M5 3h10l4 4v14H5ZM14 3v5h5M9 12h6M9 16h4",
  nova: "M12 5v14M5 12h14",
  seta: "m9 6 6 6-6 6",
  pessoa: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0Zm-12 13a8 7 0 0 1 16 0",
  carro: "M3 17v3h3v-3m12 0v3h3v-3M3 10l3-6h12l3 6M3 10h18v7H3ZM6 13h2m8 0h2",
  venda: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l3 3 5-6",
  tempo: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v6l3 2",
  busca: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
};

export function Icone({ nome }: { nome: keyof typeof caminhos }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={caminhos[nome]} />
  </svg>;
}

const links = [
  ["inicio", "/", "Início"], ["lista", "/negociacoes", "Negociações"],
  ["nova", "/negociacoes/nova", "Nova negociação"], ["funil", "/funil", "Funil"],
  ["cotacoes", "/cotacoes", "Cotações"],
] as const;

export function Painel({ perfil, atual, children }: {
  perfil: Perfil; atual: typeof links[number][0]; children: ReactNode;
}) {
  return <div className="comercial">
    <header className="topo"><div className="limite barra">
      <Link href="/"><Marca /></Link>
      <nav aria-label="Principal">
        {links.map(([icone, href, texto]) => <Link key={href} href={href} aria-current={icone === atual ? "page" : undefined}>
          <Icone nome={icone}/>{icone === "nova" ? <span>Nova<span className="max-[650px]:sr-only"> negociação</span></span> : texto}
        </Link>)}
      </nav>
      <details className="conta">
        <summary aria-label="Meu perfil e saída"><span className="avatar">{perfil.nome[0].toUpperCase()}</span>
          <span className="hidden xl:block">{perfil.nome.split(" ")[0]}</span><Icone nome="seta"/>
        </summary>
        <div className="caixa">
          <strong>{perfil.nome}</strong><p>Vendedor · {perfil.base?.nome}</p>
          <p>{perfil.whatsapp}</p><small>{perfil.id}</small><BotaoSair />
        </div>
      </details>
    </div></header>
    <main className="limite miolo">{children}</main>
  </div>;
}

export function Nova() {
  return <Link href="/negociacoes/nova" className="botao"><Icone nome="nova"/>Nova negociação</Link>;
}

export function Selo({ etapa }: { etapa: Etapa }) {
  return <span className="selo" data-etapa={etapa.id}>{etapa.nome}</span>;
}

export function Resumo({ negocio: n, etapa }: { negocio: Negociacao; etapa?: Etapa }) {
  return <Link className="linha" href={"/negociacoes/" + n.id}>
    <span className="avatar">{n.cliente.nome[0].toUpperCase()}</span>
    <span className="min-w-0 flex-1"><strong className="block truncate">{n.cliente.nome}</strong>
      <small className="block truncate">{n.veiculo.placa} · {n.veiculo.marca} {n.veiculo.modelo}</small>
    </span>
    <time className="hidden sm:block" dateTime={n.criada_em}>
      {new Date(n.criada_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}
    </time>
    {etapa && <Selo etapa={etapa}/>}<Icone nome="seta"/>
  </Link>;
}

export function Vazio({ texto }: { texto: string }) {
  return <div className="vazio"><Icone nome="lista"/><p>{texto}</p></div>;
}
