import Link from "next/link";
import { consultar, modulos, type Dados, type Modulo } from "../../admin/consulta";
import { reais } from "../../comercial/dados";
import { BotaoSair } from "../botao-sair";
import { Marca } from "../marca";
import { Cadastro, Composicao, opcoes } from "./campos";
import { dia, filtros, Precos } from "./precos";
import "./estilos.css";

const icones: Record<Modulo,string> = {
  regionais:"M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13ZM15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  bases:"M3 21h18M5 21V4h10v17m0-12h5v12M8 8h3m-3 4h3m-3 4h3",
  servicos:"M4 4h16v16H4ZM8 12l3 3 5-6",
  adicionais:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 12h8m-4-4v8",
  planos:"M2 7l10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5",
  tabelas:"M3 4h18v16H3ZM3 10h18M3 15h18M10 10v10",
  usuarios:"M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21a7 7 0 0 1 14 0M17 5a4 4 0 0 1 0 7m1 3q4 1 4 6",
};

const novos:Partial<Record<Modulo,string>> = {
  adicionais:"Novo adicional", servicos:"Novo serviço", tabelas:"Nova tabela", usuarios:"Novo usuário",
};

function resumo(d:Dados,modulo:Modulo,id:string) {
  switch(modulo) {
    case "regionais": return d.regionais.find(r=>r.id===id)?.regionais_ufs.map(x=>x.uf).sort().join(" · ") || "Sem estados";
    case "bases": return "Público "+d.bases.find(b=>b.id===id)?.publico;
    case "servicos": return d.servicos.find(s=>s.id===id)?.tipo;
    case "adicionais": return "Padrão R$ "+reais(d.adicionais.find(a=>a.id===id)!.preco_centavos);
    case "planos": return d.planos.find(p=>p.id===id)?.planos_regionais.length+" regionais";
    case "tabelas": {
      const t = d.tabelas.find(t=>t.id===id)!;
      return d.regionais.find(r=>r.id===t.regional_id)?.nome+" · "+dia(t.vigente_de)+" a "+dia(t.vigente_ate);
    }
    case "usuarios": {
      const u = d.usuarios.find(u=>u.id===id)!;
      return u.papel+" · "+(u.ativo?"Ativo":"Inativo");
    }
  }
}

export default async function Painel({searchParams}:PageProps<"/admin">) {
  const params = await searchParams;
  const ler = (k:string)=>typeof params[k]==="string" ? params[k] : "";
  const modulo = Object.hasOwn(modulos,ler("modulo")) ? ler("modulo") as Modulo : "regionais";
  const id = ler("id"), regional = ler("regional"), categoria = ler("categoria"), data = ler("data"), q = ler("q");
  const d = await consultar(modulo,id,regional);
  const precos = modulo==="tabelas";
  const novo = ler("novo") && novos[modulo];
  const itens = precos ? filtros(d,regional,categoria,data) : [...d[modulo]].sort((a,b)=>a.nome.localeCompare(b.nome,"pt-BR"));
  const visiveis = itens.filter(i=>i.nome.toLowerCase().includes(q.trim().toLowerCase()));
  const item = novo ? undefined : d[modulo].find(i=>i.id===id);
  const url = (id:string)=>"/admin?"+new URLSearchParams({modulo,id,q,...(precos && {regional,categoria,data})});
  return <main className="admin">
    <header><div className="topo">
      <Link href="/" aria-label="KartFlux · Meu perfil"><Marca escura/></Link><div className="topo"><strong>{d.admin.nome}</strong><BotaoSair/></div>
    </div></header>
    <div className="painel">
      <nav aria-label="Configuração">
        <strong>Administração</strong>
        {Object.entries(modulos).map(([k,n])=><Link key={k} href={"/admin?modulo="+k}
          aria-current={k===modulo?"page":undefined}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
              <path d={icones[k as Modulo]}/>
            </svg>{n}</Link>)}
      </nav>
      <article>
        <div className="topo"><h1>{modulos[modulo]}</h1>
          {novos[modulo] && <Link className="acao" href={"/admin?modulo="+modulo+"&novo=1#editar"}>{novos[modulo]}</Link>}
        </div>
        <form method="get" className="filtros" key={modulo+q+regional+categoria+data}>
          <input type="hidden" name="modulo" value={modulo}/>
          <label>Buscar por nome<input name="q" type="search" defaultValue={q} placeholder="Digite um nome"/></label>
          {precos && <>
            <label>Regional<select name="regional" defaultValue={regional}><option value="">Todas</option>{opcoes(d.regionais)}</select></label>
            <label>Categoria<select name="categoria" defaultValue={categoria}><option value="">Todas</option>{opcoes(d.categorias)}</select></label>
            <label>Vigente em<input type="date" name="data" defaultValue={data}/></label>
          </>}
          <button>Filtrar</button><Link href={"/admin?modulo="+modulo}>Limpar</Link>
        </form>
        <div className="colunas">
          <div className="cartao">
            <h2>Resultados · {visiveis.length}</h2>
            <div className="lista">{visiveis.map(i=><Link key={i.id} href={url(i.id)+"#editar"}
              aria-current={item?.id===i.id?"page":undefined}>{i.nome}<small>{resumo(d,modulo,i.id)}</small></Link>)}</div>
            {!visiveis.length && <p>Nenhum registro encontrado.</p>}
          </div>
          <div className="cartao" id="editar" key={modulo+":"+id+":"+novo}>
            <h2>{novo || item?.nome || (id ? "Registro indisponível" : "Selecione um registro")}</h2>
            {item || novo ? precos ?
              <Precos d={d} t={d.tabelas.find(t=>t.id===item?.id)} categoria={categoria} faixa={ler("faixa")} url={url(id)}/> :
              <><Cadastro d={d} modulo={modulo} item={item}/>
              {modulo==="planos" && item && <Composicao d={d} id={id} regional={regional}/>}</> :
              <p>Escolha um item da lista para consultar e editar os dados.</p>}
          </div>
        </div>
      </article>
    </div>
  </main>;
}
