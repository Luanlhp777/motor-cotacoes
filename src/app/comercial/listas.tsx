"use client";

import Link from "next/link";
import { useState } from "react";
import { reais, type Cliente, type Veiculo, type Etapa, type Negociacao } from "../../comercial/dados";
import { Cadastro } from "./formularios";
import { Resumo, Vazio } from "./ui";

function normalizar(texto: string) {
  return texto.toLowerCase().normalize("NFD").replace(/\p{M}|[\s().+-]/gu, "");
}

export function Lista({ aba, negocios = [], etapas = [], clientes = [], veiculos = [] }: {
  aba: "negocios" | "clientes" | "veiculos";
  negocios?: Negociacao[]; etapas?: Etapa[]; clientes?: Cliente[]; veiculos?: Veiculo[];
}) {
  const [busca, pesquisar] = useState("");
  const [etapa, filtrar] = useState("");
  const [limite, limitar] = useState(20);
  const pessoas = new Map(clientes.map(c => [c.id, c]));
  const linhas = aba === "negocios" ? negocios.filter(n => !etapa || n.etapa_id === etapa)
    : aba === "clientes" ? clientes : veiculos;
  const resultados = linhas.filter(item => {
    const v = "veiculo" in item ? item.veiculo : "placa" in item ? item : undefined;
    const c = "cliente" in item ? item.cliente : "nome" in item ? item : pessoas.get(item.cliente_id);
    return [c?.nome, c?.celular, c?.email, v?.placa, v && v.marca + " " + v.modelo]
      .some(valor => valor && normalizar(valor).includes(normalizar(busca)));
  });
  return <>
    {aba !== "negocios" && <details className="caixa secao">
      <summary>{aba === "clientes" ? "Cadastrar cliente" : "Cadastrar veículo"}</summary>
      {aba === "veiculos" && !clientes.length
        ? <Link className="link block mt-4" href="/negociacoes?aba=clientes">Cadastre um cliente primeiro →</Link>
        : <Cadastro tipo={aba} clientes={clientes}/>}
    </details>}
    <section className="caixa">
      <div className="filtros">
        <input type="search" aria-label="Pesquisar" placeholder={aba === "clientes" ? "Nome, celular ou e-mail" : "Cliente, placa ou veículo"}
          value={busca} onChange={e => { pesquisar(e.target.value); limitar(20); }}/>
        {aba === "negocios" && <select aria-label="Filtrar por etapa" value={etapa}
          onChange={e => { filtrar(e.target.value); limitar(20); }}>
          <option value="">Todas as etapas</option>
          {etapas.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
        </select>}
        <small aria-live="polite">{resultados.length} registro(s)</small>
      </div>
      {!resultados.length && <Vazio texto="Nenhum registro encontrado."/>}
      {resultados.slice(0, limite).map(item => {
        if ("etapa_id" in item) return <Resumo key={item.id} negocio={item} etapa={etapas.find(e => e.id === item.etapa_id)}/>;
        const veiculo = "placa" in item ? item : undefined;
        const cliente = "nome" in item ? item : pessoas.get(item.cliente_id);
        if (!cliente) return null;
        return <article key={item.id} className="registro">
          <strong>{veiculo ? [veiculo.placa, veiculo.marca, veiculo.modelo, veiculo.ano_modelo].join(" ") : cliente.nome}</strong>
          <p>{veiculo ? [cliente.nome, veiculo.uf, "FIPE R$ " + reais(veiculo.valor_fipe_centavos)].join(" · ")
            : cliente.celular + " · " + cliente.email}</p>
          <Link className="link" href={"/negociacoes/nova?cliente=" + cliente.id + (veiculo ? "&veiculo=" + veiculo.id : "")}>Usar em nova negociação →</Link>
          <details><summary>Editar</summary>
            {veiculo ? <Cadastro tipo="veiculos" veiculo={veiculo}/> : <Cadastro tipo="clientes" cliente={cliente}/>}
          </details>
        </article>;
      })}
      {resultados.length > limite && <button className="link m-5" onClick={() => limitar(limite + 20)}>Mostrar mais</button>}
    </section>
  </>;
}
