"use client";

import { useState, useTransition, type ReactNode } from "react";
import { criarNegociacao, moverEtapa, salvarCadastro, type Estado } from "../comercial-actions";
import type { Cliente, Veiculo, Etapa } from "../../comercial/dados";
import { CamposVeiculo } from "./veiculo";
import { Icone } from "./ui";

type Registros = { clientes: Cliente[]; veiculos: Veiculo[] };

function Envio({ acao, texto, children, compacto = false, aposCriar }: {
  aposCriar?: () => void;
  acao: (estado: Estado, dados: FormData) => Promise<Estado>;
  texto: string; children: ReactNode; compacto?: boolean;
}) {
  const [estado, mostrar] = useState<Estado>({});
  const [pendente, iniciar] = useTransition();
  return <form className={compacto ? "movimento" : "formulario"} onChange={() => mostrar({})}
    onSubmit={e => {
      e.preventDefault();
      if (pendente) return;
      const form = new FormData(e.currentTarget);
      iniciar(async () => {
        const resultado = await acao({}, form);
        if (resultado?.sucesso) aposCriar?.();
        if (resultado) mostrar(resultado);
      });
    }}>
    <fieldset disabled={pendente}>{children}</fieldset>
    <div className="acoes">
      {estado.erro && <p role="alert">{estado.erro}</p>}
      {estado.sucesso && <p className="text-emerald-700" role="status">{estado.sucesso}</p>}
      <button className="botao" disabled={pendente}>{pendente ? "Salvando…" : texto}</button>
    </div>
  </form>;
}

function CamposCliente({ cliente }: { cliente?: Cliente }) {
  return <div className="campos">
    <label>Nome do cliente<input name="nome" required autoComplete="name" maxLength={150} defaultValue={cliente?.nome}/></label>
    <label>Celular<input name="celular" required type="tel" autoComplete="tel" placeholder="(11) 90000-0000" defaultValue={cliente?.celular}/></label>
    <label>E-mail<input name="email" required type="email" autoComplete="email" maxLength={254} defaultValue={cliente?.email}/></label>
  </div>;
}

function SelecionarCliente({ clientes, valor, trocar, novo }: {
  clientes: Cliente[]; valor: string; trocar: (v: string) => void; novo: boolean;
}) {
  return <label>Cliente<select name="cliente_id" required={!novo} value={valor} onChange={e => trocar(e.target.value)}>
    <option value="">{novo ? "Cadastrar novo cliente" : "Selecione um cliente"}</option>
    {clientes.map(c => <option key={c.id} value={c.id}>{c.nome} · {c.celular}</option>)}
  </select></label>;
}

export function FormNegociacao({ clientes, veiculos, inicial, placaInicial }: Registros & {
  inicial: string; placaInicial: string;
}) {
  const [cliente, selecionar] = useState(inicial);
  const [veiculo, escolher] = useState(placaInicial);
  const pessoa = clientes.find(c => c.id === cliente);
  const opcoes = veiculos.filter(v => v.cliente_id === cliente);
  return <Envio acao={criarNegociacao} texto="Criar negociação">
    <section className="caixa secao">
      <h2><Icone nome="pessoa"/>Cliente</h2>
      {clientes.length > 0 && <SelecionarCliente clientes={clientes} valor={cliente} novo
        trocar={id => { selecionar(id); escolher(""); }}/>}
      {pessoa ? <p className="wrap-anywhere">{pessoa.celular} · {pessoa.email}</p> : <CamposCliente/>}
    </section>
    <section className="caixa secao">
      <h2><Icone nome="carro"/>Veículo</h2>
      {opcoes.length > 0 && <label>Veículo do cliente
        <select name="veiculo_id" value={veiculo} onChange={e => escolher(e.target.value)}>
          <option value="">Cadastrar novo veículo</option>
          {opcoes.map(v => <option key={v.id} value={v.id}>{v.placa} · {v.marca} {v.modelo} · {v.ano_modelo}</option>)}
        </select>
      </label>}
      {!veiculo && <CamposVeiculo key={cliente}/>}
    </section>
  </Envio>;
}

export function Cadastro({ cliente, veiculo, clientes, tipo }: {
  cliente?: Cliente; veiculo?: Veiculo; clientes?: Cliente[]; tipo: "clientes" | "veiculos";
}) {
  const [proprietario, definir] = useState("");
  const [versao, reiniciar] = useState(0);
  const id = cliente?.id ?? veiculo?.id;
  return <Envio acao={salvarCadastro} texto={id ? "Salvar alterações" : "Cadastrar"} aposCriar={() => {
    if (!id) { definir(""); reiniciar(v => v + 1); }
  }}>
    <input type="hidden" name="cadastro" value={tipo}/>
    {id && <input type="hidden" name="id" value={id}/>}
    {id && <small>As mudanças valerão para todas as negociações que usam este cadastro.</small>}
    {tipo === "clientes" ? <CamposCliente key={versao} cliente={cliente}/> : <>
      {!veiculo && <SelecionarCliente clientes={clientes ?? []} valor={proprietario} trocar={definir} novo={false}/>}
      <CamposVeiculo key={versao} veiculo={veiculo}/>
    </>}
  </Envio>;
}

export function Mover({ id, atual, etapas }: { id: string; atual: string; etapas: Etapa[] }) {
  return <Envio acao={moverEtapa} texto="Atualizar etapa" compacto>
    <input type="hidden" name="id" value={id}/>
    <select key={atual} aria-label="Etapa da negociação" name="etapa" defaultValue={atual}>
      {etapas.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
    </select>
  </Envio>;
}
