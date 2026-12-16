"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { salvar } from "./acoes";

export function Formulario({modulo,id,children}: {modulo:string; id?:string; children:ReactNode}) {
  const router = useRouter();
  const [pendente,iniciar] = useTransition();
  const [aviso,mudar] = useState<{erro?:string;ok?:boolean}>({});
  return <form method="post" onChange={()=>mudar({})} onSubmit={event=>{
    event.preventDefault();
    if (pendente) return;
    const form = new FormData(event.currentTarget);
    mudar({});
    iniciar(async()=>{
      try {
        const r = await salvar(form);
        if ("erro" in r) return mudar({erro:r.erro});
        mudar({ok:true});
        if (!id) {
          const url = new URLSearchParams(modulo==="faixas"
            ? {modulo:"tabelas",id:String(form.get("tabela")),faixa:r.id}
            : {modulo,id:r.id});
          router.replace("/admin?"+url,{scroll:false});
        }
      } catch {
        mudar({erro:"Conexão interrompida. Confira os dados antes de repetir."});
      }
    });
  }}>
    <input type="hidden" name="modulo" value={modulo}/>
    <input type="hidden" name="id" value={id ?? ""}/>
    <fieldset disabled={pendente || (!id && aviso.ok)}>{children}</fieldset>
    <footer>
      <button disabled={pendente || (!id && aviso.ok)}>{pendente ? "Salvando…" : "Salvar alterações"}</button>
      {aviso.erro && <span role="alert">{aviso.erro}</span>}
      {aviso.ok && <span role="status">Dados salvos.</span>}
    </footer>
  </form>;
}
