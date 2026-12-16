import { Marca } from "../../marca";

export default function Indisponivel() {
  return <main className="kf-estado">
    <section>
      <Marca/>
      <h1 className="mt-8 mb-2 text-2xl font-bold">Proposta indisponível</h1>
      <p>Confira o endereço recebido ou solicite uma nova proposta ao vendedor.</p>
    </section>
  </main>;
}
