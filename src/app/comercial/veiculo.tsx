"use client";

import { useCallback, useEffect, useState } from "react";
import { reais, tipos, ufs, type Veiculo } from "../../comercial/dados";
import type { Opcao, ResultadoFipe } from "../../comercial/fipe";

type Dados = { marca: string; modelo: string; ano: string; valor: string };
const vazio: Dados = { marca: "", modelo: "", ano: "", valor: "" };

function BuscaFipe({ tipo, aplicar, limpar }: { tipo: string; aplicar: (dados: Dados) => void; limpar: () => void }) {
  const [marca, selecionarMarca] = useState("");
  const [modelo, selecionarModelo] = useState("");
  const [ano, selecionarAno] = useState("");
  const [listas, definirListas] = useState<Record<string, Opcao[]>>({});
  const [mensagem, informar] = useState("");
  const [ocupado, aguardar] = useState(true);
  const [tentativa, repetir] = useState(0);

  useEffect(() => {
    const controle = new AbortController();
    const params = new URLSearchParams({ tipo });
    if (marca) params.set("marca", marca);
    if (modelo) params.set("modelo", modelo);
    if (ano) params.set("ano", ano);
    const indice = modelo ? "ano" : marca ? "modelo" : "marca";
    async function consultar() {
      try {
        const resposta = await fetch("/api/fipe?" + params, { signal: controle.signal });
        const dados: ResultadoFipe | { erro: string } = await resposta.json();
        if (controle.signal.aborted) return;
        if ("erro" in dados) informar(dados.erro);
        else if ("opcoes" in dados) definirListas(atual => ({ ...atual, [indice]: dados.opcoes }));
        else aplicar({ marca: dados.marca, modelo: dados.modelo, ano: String(dados.ano ?? ""), valor: reais(dados.valor) });
      } catch {
        if (!controle.signal.aborted) informar("Não foi possível consultar a FIPE.");
      } finally {
        if (!controle.signal.aborted) aguardar(false);
      }
    }
    void consultar();
    return () => controle.abort();
  }, [marca, modelo, ano, tipo, tentativa, aplicar]);

  function iniciar() {
    informar("");
    aguardar(true);
  }
  return <div className="bloco-fipe">
    <div className="campos">
      {[
        { titulo: "Marca FIPE", chave: "marca", atual: marca, trocar: (v: string) => {
          selecionarMarca(v); selecionarModelo(""); selecionarAno(""); definirListas({ marca: listas.marca });
        } },
        { titulo: "Modelo FIPE", chave: "modelo", atual: modelo, trocar: (v: string) => {
          selecionarModelo(v); selecionarAno(""); definirListas({ marca: listas.marca, modelo: listas.modelo });
        } },
        { titulo: "Ano e combustível", chave: "ano", atual: ano, trocar: selecionarAno },
      ].map(({ titulo, chave, atual, trocar }) =>
        <label key={chave}>{titulo}
          <select disabled={!listas[chave]} value={atual} onChange={e => { limpar(); iniciar(); trocar(e.target.value); }}>
            <option value="" disabled>Selecione</option>
            {listas[chave]?.map(o => <option value={o.code} key={o.code}>{o.name}</option>)}
          </select>
        </label>)}
    </div>
    <p role="status">{ocupado ? "Consultando a FIPE…" : mensagem
      ? <>{mensagem} Você pode preencher os campos manualmente. <button type="button" className="link" onClick={() => {
        iniciar(); repetir(t => t + 1);
      }}>Tentar novamente</button></> : "Escolha a marca, o modelo e o ano para preencher os dados."}</p>
  </div>;
}

export function CamposVeiculo({ veiculo }: { veiculo?: Veiculo }) {
  const [tipo, selecionarTipo] = useState<string>(veiculo?.tipo ?? "carro");
  const [busca, exibir] = useState(false);
  const [dados, preencher] = useState<Dados>(veiculo ? {
    marca: veiculo.marca, modelo: veiculo.modelo, ano: String(veiculo.ano_modelo ?? ""),
    valor: reais(veiculo.valor_fipe_centavos),
  } : vazio);
  const [consultado, confirmar] = useState(false);
  const aplicar = useCallback((d: Dados) => {
    preencher(d);
    confirmar(true);
    exibir(false);
  }, []);
  function editar(d: Partial<Dados>) {
    preencher({ ...dados, ...d });
    confirmar(false);
    exibir(false);
  }
  return <>
    <div className="campos">
      <label>Placa<input name="placa" required placeholder="ABC1D23" className="uppercase" maxLength={8} defaultValue={veiculo?.placa}/></label>
      <label>Tipo<select name="tipo" value={tipo} onChange={e => {
        selecionarTipo(e.target.value); preencher(vazio); confirmar(false);
      }}>
        {Object.entries(tipos).map(([id, nome]) => <option value={id} key={id}>{nome}</option>)}
      </select></label>
      <label>UF de circulação<select name="uf" required defaultValue={veiculo?.uf ?? ""}>
        <option value="" disabled>Selecione</option>{ufs.map(uf => <option key={uf}>{uf}</option>)}
      </select></label>
    </div>
    <div className="ajuda">
      <button className="link" type="button" aria-expanded={busca} onClick={() => exibir(!busca)}>
        {busca ? "Voltar ao preenchimento manual" : "Consultar FIPE"}
      </button>
      <small role="status">{consultado && !dados.ano
        ? "A FIPE retornou o preço zero km. Informe o ano-modelo manualmente."
        : consultado ? "Dados preenchidos pela FIPE. Confira os valores." : "Ou informe os dados manualmente."}</small>
    </div>
    {busca && <BuscaFipe key={tipo} tipo={tipo} aplicar={aplicar} limpar={() => {
      preencher(vazio); confirmar(false);
    }}/>}
    <div className="campos dois">
      <label>Marca<input name="marca" required maxLength={100} value={dados.marca} onChange={e => editar({ marca: e.target.value })}/></label>
      <label>Modelo<input name="modelo" required maxLength={200} value={dados.modelo} onChange={e => editar({ modelo: e.target.value })}/></label>
      <label>Ano-modelo<input name="ano_modelo" required inputMode="numeric" maxLength={4} value={dados.ano} onChange={e => editar({ ano: e.target.value })}/></label>
      <label>Valor FIPE (R$)<input name="valor" required inputMode="decimal" placeholder="0,00" value={dados.valor} onChange={e => editar({ valor: e.target.value })}/></label>
    </div>
  </>;
}
