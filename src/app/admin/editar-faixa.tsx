"use client";

import { useState } from "react";
import type { Dados, Faixa } from "../../admin/consulta";
import { Dinheiro, opcoes } from "./campos";
import { Formulario } from "./formulario";

export function EditarFaixa({categorias,planos,tabela,f,categoria}:{
  categorias: Dados["categorias"]; planos: Dados["planos"]; tabela:string; f?:Faixa; categoria:string;
}) {
  const [selecao, selecionar] = useState(f?.categoria_id ?? categoria);
  const tipo = categorias.find(c=>c.id===selecao)?.tipo_veiculo;
  const disponiveis = planos.filter(p=>tipo && p.tipo_veiculo===tipo);
  return <Formulario modulo="faixas" id={f?.id}>
    <input type="hidden" name="tabela" value={tabela}/>
    <label>Categoria<select name="categoria" value={selecao} onChange={e=>selecionar(e.target.value)} required>
      <option value="">Selecione</option>{opcoes(categorias)}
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
    {!disponiveis.length && <p>{tipo ? "Nenhum plano para este tipo de veículo." : "Selecione a categoria."}</p>}
    <div className="pares">{disponiveis.map(p=><div key={p.id}>
      <input type="hidden" name="planos" value={p.id}/>
      <Dinheiro nome={"mensal:"+p.id} titulo={p.nome} opcional valor={f?.mensalidades.find(m=>m.plano_id===p.id)?.valor_centavos}/>
    </div>)}</div>
  </Formulario>;
}
