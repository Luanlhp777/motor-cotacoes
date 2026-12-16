import { Marca } from "./marca";

export function Estado({ texto, tentar }: { texto:string; tentar?:()=>void }) {
  return <main className="kf-estado">
    <section>
      <Marca/>
      {tentar ? <>
        <h1 role="alert">{texto}</h1>
        <button onClick={tentar}>Tentar novamente</button>
      </> : <p role="status">{texto}</p>}
    </section>
  </main>;
}
