"use client";

import { useActionState } from "react";
import { sair } from "./auth-actions";

export function BotaoSair() {
  const [erro, acao, pendente] = useActionState(sair, "");
  return (
    <form action={acao}>
      <button disabled={pendente} className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M10 4H4v16h6M9 12h12m-5-5 5 5-5 5"/>
        </svg>
        {pendente ? "Saindo…" : "Sair"}
      </button>
      {erro && <p role="alert" className="mt-2 text-sm text-red-700">{erro}</p>}
    </form>
  );
}
