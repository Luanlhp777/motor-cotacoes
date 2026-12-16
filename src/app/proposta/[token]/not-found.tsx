import { Marca } from "../../marca";

export default function Indisponivel() {
  return <main className="grid min-h-dvh place-items-center bg-slate-50 p-6">
    <section className="max-w-md rounded-2xl border border-slate-200 bg-white p-7">
      <Marca/>
      <h1 className="mt-8 mb-2 text-2xl font-bold">Proposta indisponível</h1>
      <p>Confira o endereço recebido ou solicite uma nova proposta ao vendedor.</p>
    </section>
  </main>;
}
