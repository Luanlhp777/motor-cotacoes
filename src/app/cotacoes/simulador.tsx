"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import type { Resposta } from "../../comercial/cotador";
import { processar } from "./acoes";
import { Resultado } from "./resultado";

export function Simulador({ id, data, inicial }: { id: string; data: string; inicial: Resposta }) {
  const [estado, definir] = useState(inicial);
  const [alterado, alterar] = useState(false);
  const [pendente, iniciar] = useTransition();
  const enviando = useRef(false);
  const p = estado.previa;
  const ok = p?.resultado.status === "ok";
  const aviso = estado.erro || estado.aviso || (alterado ? "Prévia desatualizada. Recalcule para conferir as alterações." : "");
  return <form className="cotador" onChange={() => {
    alterar(true);
    definir({ previa: p });
  }} onSubmit={e => {
    e.preventDefault();
    if (enviando.current) return;
    const form = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    enviando.current = true;
    iniciar(async () => {
      try {
        const resposta = await processar(id, form);
        if (resposta) {
          definir({ ...resposta, previa: resposta.previa ?? p });
          alterar(!resposta.previa);
        }
      } finally {
        enviando.current = false;
      }
    });
  }}>
    <fieldset disabled={pendente} key={p?.versao ?? "inicial"}>
      <section className="caixa secao ajustes">
        <label>Data da cotação<input name="data" type="date" required max={data} defaultValue={p?.resultado.data ?? data}/></label>
        {ok && <>
          <label>Cupom<select name="cupom" defaultValue={p.resultado.planos[0].cupom_pct ?? ""}>
            <option value="">Sem desconto</option>
            {[5,10,15].map(v => <option key={v} value={v}>{v}%</option>)}
          </select></label>
          <label className="opcao"><input type="radio" name="plano" value=""
            defaultChecked={!p.resultado.planos.some(plano => plano.selecionado)}/>Sem plano escolhido</label>
        </>}
        <button className="botao" name="acao" value="calcular">Recalcular</button>
      </section>
      {aviso && <p className="aviso" role="alert">{aviso}</p>}
      {p && <>
        <input type="hidden" name="pedido" value={p.pedido}/>
        <input type="hidden" name="versao" value={p.versao}/>
        <p className="subtitulo">Cliente <strong>{p.cliente}</strong> · {p.vendedor} · {p.nome_base} · {p.whatsapp}</p>
        <Resultado resultado={p.resultado} categoria={p.nome_categoria} adesoes={p.adesoes}/>
        <div className="caixa secao confirmar">
          <div>
            <strong>{pendente ? "Processando…" : aviso || "Confira os dados antes de emitir."}</strong>
            <Link className="link block" href={"/cotacoes?negociacao=" + id}>Consultar histórico</Link>
          </div>
          {alterado ? <button className="botao" name="acao" value="calcular">Atualizar prévia</button>
            : <button className="botao" name="acao" value="emitir">{ok ? "Emitir cotação" : "Registrar fora da tabela"}</button>}
        </div>
      </>}
    </fieldset>
  </form>;
}
