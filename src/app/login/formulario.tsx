"use client";

import { useActionState, useState } from "react";
import { entrar } from "../auth-actions";

export function Formulario() {
  const [erro, acao, pendente] = useActionState(entrar, "");
  const [visivel, mostrar] = useState(false);
  const [email, editarEmail] = useState("");
  return (
    <form action={acao} className="mt-9 grid gap-6" noValidate>
      <div>
        <label htmlFor="email">E-mail</label>
        <div className="campo">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <rect x="2" y="4.5" width="20" height="15" rx="3"/>
            <path d="m3 6 9 7 9-7"/>
          </svg>
          <input id="email" name="email" type="email" autoComplete="username" required
            placeholder="seu@email.com" value={email} onChange={e => editarEmail(e.target.value)} />
        </div>
      </div>
      <div>
        <label htmlFor="senha">Senha</label>
        <div className="campo">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <rect x="4" y="10" width="16" height="11" rx="2.5"/>
            <path d="M7 10V7a5 5 0 0 1 10 0v3M12 14v3"/>
          </svg>
          <input id="senha" name="senha" type={visivel ? "text" : "password"} required
            placeholder="Digite sua senha" autoComplete="current-password" />
          <button type="button" onClick={() => mostrar(!visivel)}
            aria-label={visivel ? "Ocultar senha" : "Mostrar senha"} className="p-3 hover:text-blue-700">
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/>
              <circle cx="12" cy="12" r="3"/>
              {visivel && <path d="m3 3 18 18"/>}
            </svg>
          </button>
        </div>
      </div>
      {erro && !pendente && <p role="alert" className="text-sm font-medium text-red-700">{erro}</p>}
      <button disabled={pendente} className="mt-1 flex h-14 items-center justify-center gap-3 rounded-xl bg-[var(--azul)] font-semibold text-white shadow-lg shadow-blue-600/15 hover:bg-blue-700">
        {pendente ? "Entrando…" : "Entrar"}
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none">
          <path d="M3 12h17m-7-7 7 7-7 7"/>
        </svg>
      </button>
    </form>
  );
}
