"use client";

export default function Erro({ reset }: { reset: () => void }) {
  return <main className="p-10 text-center">
    <h1 className="mb-5 text-xl font-bold">Não foi possível carregar os dados da carteira.</h1>
    <button className="rounded-lg bg-blue-700 px-5 py-3 text-white" onClick={reset}>Tentar novamente</button>
  </main>;
}
