import type { Cotacao, ForaDaTabela } from "../../domain/cotacao";
import { reais, tipos } from "../../comercial/dados";

export function dataBR(data: string) {
  return data.split("-").reverse().join("/");
}

export function motivo(fora: ForaDaTabela) {
  switch (fora.motivo) {
    case "nao_coberto": return "Sem plano disponível para esse veículo.";
    case "ano_nao_coberto": return "Cobertura a partir do ano-modelo " + fora.cobre_desde + ".";
    case "acima_do_teto": return "Valor FIPE acima do teto de R$ " + reais(fora.teto_centavos!) + ".";
    case "sem_faixa": return "Não há faixa de preço para esta categoria e valor FIPE.";
  }
}

type Props = {
  resultado: Cotacao | ForaDaTabela;
  categoria?: string | null;
  adesoes?: Record<string, number>;
};

export function Resultado({ resultado: r, categoria, adesoes }: Props) {
  const v = r.veiculo;
  return <>
    <section className="caixa secao ficha">
      <div>
        <small>{tipos[v.tipo]} · {v.placa} · {v.uf ?? "Sem UF"}</small>
        <h2>{v.marca} {v.modelo} {v.ano_modelo}</h2>
        <p>FIPE R$ {reais(v.valor_fipe_centavos)} · {categoria ?? r.categoria ?? "Sem categoria"}</p>
      </div>
      <div>
        <small>{r.nome_regional}</small>
        <strong>{r.nome_tabela}</strong>
        <p>Data da cotação {dataBR(r.data)}</p>
      </div>
      {r.status === "ok" && <div>
        <small>Validade da proposta</small>
        <strong>Até {dataBR(r.valida_ate)}</strong>
        <p>{r.cobra_rastreador ? "Rastreador obrigatório" : "Rastreador dispensado"}</p>
      </div>}
    </section>
    {r.status === "fora_da_tabela" ? <section className="caixa secao fora">
      <h2>Fora da tabela</h2><p>{motivo(r)}</p>
      <p>Registro sem planos e sem proposta comercial.</p>
    </section> : <>
      <div className="condicoes">
        <span>Faixa FIPE <strong>R$ {reais(r.faixa[0])} a R$ {reais(r.faixa[1])}</strong></span>
        <span>Participação {r.participacao.tipo === "fixa" ? "fixa" : reais(r.participacao.bps!) + "% da FIPE"}
          <strong> R$ {reais(r.participacao.valor_centavos)}</strong></span>
        <span>Adesão da cotação <strong>R$ {reais(r.adesao_final_centavos)}</strong></span>
      </div>
      <div className="comparacao">
        {r.planos.map(p => <section className="caixa secao plano" key={p.plano} data-escolhido={p.selecionado}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2>{p.nome}</h2>
            {adesoes ? <label className="opcao">
              <input type="radio" name="plano" value={p.plano} defaultChecked={p.selecionado}/>Escolher {p.nome}
            </label> : p.selecionado && <span className="selo">Escolhido</span>}
          </div>
          <div className="preco">
            <strong>R$ {reais(p.mensalidade_final_centavos)}</strong> / mês
            <p>Mensalidade original de R$ {reais(p.mensalidade_original_centavos)}</p>
          </div>
          <dl className="valores">
            <div><dt>Adicionais</dt><dd>R$ {reais(p.adicionais_centavos)}</dd></div>
            <div><dt>Cupom</dt><dd>{p.cupom_pct ? p.cupom_pct + "%" : "Sem desconto"}</dd></div>
            <div><dt>Adesão original</dt><dd>R$ {reais(p.adesao_original_centavos)}</dd></div>
            <div><dt>Adesão final</dt><dd>R$ {reais(p.adesao_final_centavos)}</dd></div>
          </dl>
          {adesoes && <label>Negociar adesão (R$)
            <input name={"adesao:" + p.plano} inputMode="decimal" placeholder="Manter valor original"
              defaultValue={Object.hasOwn(adesoes, p.plano) ? reais(adesoes[p.plano]) : ""}/>
          </label>}
          <h3>Adicionais por mês</h3>
          {p.adicionais.length === 0 && <small>Sem adicionais disponíveis.</small>}
          {p.adicionais.map(a => <label key={a.id} className="opcao">
            {adesoes ? <input type="checkbox" name={"extra:" + p.plano} value={a.id} defaultChecked={a.marcado}/>
              : <span className="selo">{a.marcado ? "Incluído" : "Não incluído"}</span>}
            <span>{a.nome}</span><b>R$ {reais(a.preco_centavos)}</b>
          </label>)}
          <h3>Serviços incluídos ({p.qtd_servicos})</h3>
          <ul>{p.servicos.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </section>)}
      </div>
    </>}
  </>;
}
