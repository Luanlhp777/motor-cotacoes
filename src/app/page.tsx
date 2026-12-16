import { redirect } from "next/navigation";
import Link from "next/link";
import { ErroAcesso, exigirUsuario } from "../lib/auth/acesso";
import { BotaoSair } from "./botao-sair";
import { Marca } from "./marca";
import { InicioComercial } from "./comercial/inicio";

export default async function Inicio() {
  const perfil = await exigirUsuario().catch((erro: unknown) => {
    if (erro instanceof ErroAcesso) redirect("/login");
    throw erro;
  });
  if (perfil.papel === "vendedor") return <InicioComercial />;
  const campos = [
    ["Identificador", perfil.id],
    ["Papel", perfil.papel === "administrador" ? "Administrador" : "Vendedor"],
    ["Situação", "Ativo"],
    ["Base", perfil.base?.nome ?? "Sem base associada"],
    ["WhatsApp comercial", perfil.whatsapp ?? "Não informado"],
  ];

  return (
    <main className="min-h-dvh bg-[var(--gelo)]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-5">
          <Marca />
          <BotaoSair />
        </div>
      </header>
      <section className="mx-auto max-w-2xl px-5 py-12 sm:py-20">
        <Link href="/admin" className="mb-8 inline-block rounded-xl bg-[var(--azul)] px-5 py-3 font-semibold text-white">Painel administrativo →</Link>
        <p className="text-sm font-semibold text-blue-700">Meu perfil</p>
        <h1 className="mt-2 mb-8 text-4xl font-bold tracking-tight wrap-anywhere">{perfil.nome}</h1>
        <dl className="divide-y divide-slate-200 rounded-2xl bg-white px-6 py-2 shadow-sm">
          {campos.map(([campo, valor]) => (
            <div key={campo} className="grid gap-1 py-5 sm:grid-cols-[180px_1fr]">
              <dt className="text-slate-600">{campo}</dt>
              <dd className="font-medium wrap-anywhere">{valor}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
