"use client";

import { useState } from "react";

export function Compartilhar({ url, numero }: { url: string; numero: number }) {
  const [estado, atualizar] = useState<"pronto" | "copiando" | "copiado" | "falha">("pronto");
  async function copiar() {
    atualizar("copiando");
    try {
      await navigator.clipboard.writeText(url);
      atualizar("copiado");
    } catch {
      atualizar("falha");
    }
  }
  const mensagem = "Confira a proposta nº " + numero + " do Motor de Cotações: " + url;
  return <section className="caixa secao">
    <h2>Proposta comercial</h2>
    <div className="flex flex-wrap items-center gap-4">
      <a className="botao" href={url} target="_blank" rel="noopener noreferrer">Abrir proposta ↗</a>
      <button className="link" type="button" onClick={copiar} disabled={estado === "copiando"}>Copiar link</button>
      <a className="link" href={"https://wa.me/?text=" + encodeURIComponent(mensagem)}
        target="_blank" rel="noopener noreferrer">Compartilhar pelo WhatsApp ↗</a>
    </div>
    <p role="status">{estado === "copiado" ? "Link copiado." : estado === "falha"
      ? "Não foi possível copiar. Abra a proposta e copie o endereço do navegador."
      : "Qualquer pessoa com o link pode consultar esta proposta enquanto estiver válida."}</p>
  </section>;
}
