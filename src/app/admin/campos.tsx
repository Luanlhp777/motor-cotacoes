import Link from "next/link";
import type { Dados, Item, Modulo } from "../../admin/consulta";
import { reais, tipos, ufs } from "../../comercial/dados";
import { Formulario } from "./formulario";

export function opcoes(itens:Item[]) {
  return itens.map(i=><option key={i.id} value={i.id}>{i.nome}</option>);
}

export function Dinheiro({nome,titulo,valor,opcional=false}:{
  nome:string; titulo:string; valor?:number|null; opcional?:boolean;
}) {
  return <label>{titulo}<input name={nome} inputMode="decimal" placeholder="0,00" required={!opcional}
    defaultValue={valor == null ? "" : reais(valor).replaceAll(".","")}/></label>;
}

export function Nome({item}:{item?:Item}) {
  return <label>Nome<input name="nome" defaultValue={item?.nome} required maxLength={500}/></label>;
}

export function Cadastro({d,modulo,item}:{d:Dados;modulo:Modulo;item?:Item}) {
  const id = item?.id;
  const usuario = d.usuarios.find(i=>i.id===id);
  const base = d.bases.find(i=>i.id===id);
  const servico = d.servicos.find(i=>i.id===id);
  const plano = d.planos.find(i=>i.id===id);
  const proprio = d.admin.id === id;
  return <Formulario modulo={modulo} id={id}>
    <Nome item={item}/>
    {modulo==="regionais" && <>
      <h3>Estados atendidos</h3>
      <p>Marcar uma UF de outra regional transfere o atendimento ao salvar. Desmarcar deixa a UF sem regional.</p>
      <div className="pares">{ufs.map(uf=>{
        const atual = d.regionais.find(r=>r.regionais_ufs.some(v=>v.uf===uf));
        return <label key={uf}><input type="checkbox" name="ufs" value={uf} defaultChecked={atual?.id===id}/>
          {uf} <small>{atual?.nome ?? "Livre"}</small></label>;
      })}</div>
    </>}
    {base && <>
      <label>Público<select name="publico" defaultValue={base.publico}>
        <option value="interno">Interno</option><option value="externo">Externo</option>
      </select></label>
      <h3>Regionais atendidas</h3>
      {d.regionais.map(r=><label key={r.id}><input type="checkbox" name="regionais" value={r.id}
        defaultChecked={base.bases_regionais.some(b=>b.regional_id===r.id)}/>{r.nome}</label>)}
    </>}
    {modulo==="servicos" && <>
      <label>Tipo<input name="tipo" required defaultValue={servico?.tipo} list="tipos-servico"/></label>
      <datalist id="tipos-servico">{[...new Set(d.servicos.map(s=>s.tipo))].map(t=><option key={t}>{t}</option>)}</datalist>
    </>}
    {plano && <div className="pares">
      <label>Tipo de veículo<select name="tipo" defaultValue={plano.tipo_veiculo}>
        {Object.entries(tipos).map(([k,v])=><option value={k} key={k}>{v}</option>)}
      </select></label>
      <label>Ordem de apresentação<input name="ordem" type="number" required min="0" defaultValue={plano.ordem}/></label>
    </div>}
    {(plano || modulo==="servicos") && <label>Descrição<textarea name="descricao" rows={3}
      defaultValue={plano?.descricao ?? servico?.descricao ?? ""}/></label>}
    {modulo==="adicionais" && <>
      <Dinheiro nome="preco" titulo="Preço padrão (R$)" valor={d.adicionais.find(a=>a.id===id)?.preco_centavos}/>
      <p>Os preços já definidos nos planos permanecem iguais. Edite cada oferta na composição regional.</p>
    </>}
    {modulo==="usuarios" && <>
      {!usuario && <>
        <label>E-mail confirmado pelo administrador<input type="email" name="email" autoComplete="off" required/></label>
        <label>Senha inicial · 12 a 128 caracteres<input type="password" name="senha" autoComplete="new-password"
          minLength={12} maxLength={128} required/></label>
      </>}
      <div className="pares">
        <label>Papel<select name="papel" defaultValue={usuario?.papel ?? "vendedor"}>
          {!proprio && <option value="vendedor">Vendedor</option>}<option value="administrador">Administrador</option>
        </select></label>
        <label>Base<select name="base" defaultValue={usuario?.base_id ?? ""}>
          <option value="">Sem base</option>{opcoes(d.bases)}
        </select></label>
      </div>
      <label>WhatsApp comercial<input name="whatsapp" type="tel" placeholder="+55 DDD número" defaultValue={usuario?.whatsapp ?? ""}/></label>
      <p>Base e WhatsApp são obrigatórios para vendedores.</p>
      {proprio ? <><input type="hidden" name="ativo"/><p>Seu acesso administrativo está protegido.</p></> :
        <label><input type="checkbox" name="ativo" defaultChecked={usuario?.ativo ?? true}/>Acesso ativo</label>}
    </>}
  </Formulario>;
}

export function Composicao({d,id,regional}:{d:Dados;id:string;regional:string}) {
  const plano = d.planos.find(p=>p.id===id)!;
  const atende = (r:string)=>plano.planos_regionais.some(p=>p.regional_id===r);
  const atual = d.regionais.find(r=>r.id===regional);
  const servicos = d.servicos.map(s=>({...s,vinculo:d.coberturas.find(v=>v.servico_id===s.id)}))
    .sort((a,b)=>(a.vinculo?.ordem ?? Infinity)-(b.vinculo?.ordem ?? Infinity));
  const proxima = Math.max(-1,...d.coberturas.map(s=>s.ordem))+1;
  const extras = d.adicionais.map(a=>({...a,vinculo:d.ofertas.find(o=>o.adicional_id===a.id)}))
    .sort((a,b)=>(a.vinculo?.ordem ?? Infinity)-(b.vinculo?.ordem ?? Infinity));
  return <section id="composicao">
    <h2>Composição regional</h2>
    <p>Salve a composição atual antes de trocar de regional. Cada gravação afeta apenas a regional selecionada.</p>
    <div className="abas">{d.regionais.map(r=><Link key={r.id} aria-current={regional===r.id ? "page":undefined}
      href={"/admin?"+new URLSearchParams({modulo:"planos",id,regional:r.id})+"#composicao"}>
      {r.nome} · {atende(r.id) ? "Atende":"Não atende"}</Link>)}</div>
    {atual && <Formulario key={regional} modulo="composicao" id={id}>
      <input type="hidden" name="regional" value={regional}/>
      <label><input type="checkbox" name="atende" defaultChecked={atende(regional)}/>Oferecer em {atual.nome}</label>
      {atende(regional) && <label><input type="checkbox" name="remover"/>Se desmarcar o atendimento, confirmo a remoção desta composição.</label>}
      <h3>Adicionais · preço regional em R$</h3>
      {extras.map(a=><div key={a.id} className="pares linha">
        <label><input type="checkbox" name="adicionais" value={a.id} defaultChecked={!!a.vinculo}/>{a.nome}
          <small> · Padrão R$ {reais(a.preco_centavos)}</small></label>
        <Dinheiro nome={"preco:"+a.id} titulo="Preço da oferta" valor={a.vinculo?.preco_centavos ?? a.preco_centavos} opcional/>
      </div>)}
      <h3>Serviços e coberturas</h3>
      {servicos.map((s,i)=><div key={s.id} className="linha">
        <label><input type="checkbox" name="servicos" value={s.id} defaultChecked={!!s.vinculo}/>{s.nome}</label>
        <div className="detalhe">
          <label>Ordem<input type="number" name={"ordem:"+s.id} min="0" defaultValue={s.vinculo?.ordem ?? proxima+i}/></label>
          <label>Detalhe<input name={"detalhe:"+s.id} defaultValue={s.vinculo?.detalhe ?? ""}/></label>
        </div>
      </div>)}
    </Formulario>}
  </section>;
}
