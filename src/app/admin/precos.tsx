import Link from "next/link";
import type { Dados, Faixa } from "../../admin/consulta";
import { reais } from "../../comercial/dados";
import { Dinheiro, Nome, opcoes } from "./campos";
import { Formulario } from "./formulario";

type Tabela = Dados["tabelas"][number];
export const dia = (data:string|null)=> data ? data.split("-").reverse().join("/") : "sem fim";

export function filtros(d:Dados,regional:string,categoria:string,data:string) {
  const vigentes = d.tabelas.filter(t=>(!regional || t.regional_id===regional)
    && (!data || (t.vigente_de<=data && (!t.vigente_ate || data<=t.vigente_ate))))
    .sort((a,b)=>b.vigente_de.localeCompare(a.vigente_de));
  return vigentes.filter((t,i)=> (!data || i===vigentes.findIndex(x=>x.regional_id===t.regional_id))
    && (!categoria || d.faixas.some(f=>f.tabela_id===t.id && f.categoria_id===categoria)));
}

function EditarFaixa({d,t,f,categoria}:{d:Dados;t:Tabela;f?:Faixa;categoria:string}) {
  return <Formulario modulo="faixas" id={f?.id}>
    <input type="hidden" name="tabela" value={t.id}/>
    <label>Categoria<select name="categoria" defaultValue={f?.categoria_id ?? categoria} required>
      <option value="">Selecione</option>{opcoes(d.categorias)}
    </select></label>
    <div className="pares">
      <Dinheiro nome="de" titulo="FIPE de (R$)" valor={f?.fipe_de_centavos}/>
      <Dinheiro nome="ate" titulo="FIPE até (R$)" valor={f?.fipe_ate_centavos}/>
      <label>Participação<select name="participacao_tipo" defaultValue={f?.participacao_tipo}>
        <option value="fixa">Fixa em reais</option><option value="percentual">Percentual da FIPE</option>
      </select></label>
      <Dinheiro nome="participacao" titulo="Participação (R$ ou %)" valor={f?.participacao_centavos ?? f?.participacao_bps}/>
      <Dinheiro nome="adesao" titulo="Adesão específica (R$)" valor={f?.adesao_centavos} opcional/>
      <label><input type="checkbox" name="rastreador" defaultChecked={f?.cobra_rastreador}/>Exigir rastreador</label>
    </div>
    <p>Adesão em branco usa o padrão. Para percentuais, digite 7,50 para representar 7,5%.</p>
    <h3>Mensalidades em reais</h3>
    <p>Deixe em branco para retirar a mensalidade da faixa. Zero é um valor explícito.</p>
    <div className="pares">{d.planos.map(p=><div key={p.id}>
      <input type="hidden" name="planos" value={p.id}/>
      <Dinheiro nome={"mensal:"+p.id} titulo={p.nome} opcional valor={f?.mensalidades.find(m=>m.plano_id===p.id)?.valor_centavos}/>
    </div>)}</div>
  </Formulario>;
}

export function Precos({d,t,faixa,categoria,url}:{d:Dados;t?:Tabela;faixa:string;categoria:string;url:string}) {
  const faixas = d.faixas.filter(f=>f.tabela_id===t?.id && (!categoria || categoria===f.categoria_id))
    .sort((a,b)=>a.categoria_id.localeCompare(b.categoria_id) || a.fipe_de_centavos-b.fipe_de_centavos);
  const atual = faixas.find(f=>f.id===faixa);
  return <>
    <Formulario modulo="tabelas" id={t?.id}>
      <Nome item={t}/>
      {t ? <p>{d.regionais.find(r=>r.id===t.regional_id)?.nome} · Lista {t.lista_id}</p> :
        <div className="pares">
          <label>Regional<select required name="regional">{opcoes(d.regionais)}</select></label>
          <label>Lista de veículos<select required name="lista">{d.listas.map(l=><option key={l.id}>{l.id}</option>)}</select></label>
        </div>}
      <div className="pares">
        <label>Vigente de<input type="date" name="inicio" required defaultValue={t?.vigente_de}/></label>
        <label>Até (opcional)<input type="date" name="fim" defaultValue={t?.vigente_ate ?? ""}/></label>
      </div>
      <Dinheiro nome="adesao" titulo="Adesão padrão (R$)" valor={t?.adesao_padrao_centavos}/>
      <p>As duas datas são inclusivas. Em vigências simultâneas vale o início mais recente.</p>
    </Formulario>
    {t && <section>
      <div className="topo"><h2>Faixas FIPE · {faixas.length}</h2>
        <Link className="acao" href={url+"&faixa=nova#faixa"}>Nova faixa</Link></div>
      <div className="lista curta">{faixas.map(f=><Link key={f.id} aria-current={f===atual?"page":undefined}
        href={url+"&faixa="+f.id+"#faixa"}>
        {d.categorias.find(c=>c.id===f.categoria_id)?.nome}
        <small>R$ {reais(f.fipe_de_centavos)} a R$ {reais(f.fipe_ate_centavos)}</small>
      </Link>)}</div>
      {faixa && <section id="faixa" key={faixa}>
        <h2>{atual ? "Editar faixa" : "Nova faixa"}</h2>
        {atual || faixa==="nova" ? <EditarFaixa d={d} t={t} f={atual} categoria={categoria}/> : <p>Faixa indisponível.</p>}
      </section>}
    </section>}
  </>;
}
