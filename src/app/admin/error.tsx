"use client";

export default function Erro({reset}:{reset:()=>void}) {
  return <main className="p-10 text-center">
    <p role="alert">Não foi possível carregar as configurações. Confira sua conexão e seu acesso.</p>
    <button className="mt-4 font-semibold text-blue-700" onClick={reset}>Tentar novamente</button>
  </main>;
}
