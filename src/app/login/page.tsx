import { redirect } from "next/navigation";
import { ErroAcesso, exigirUsuario } from "../../lib/auth/acesso";
import { Marca } from "../marca";
import { Formulario } from "./formulario";
import { BotaoSair } from "../botao-sair";

export default async function Login() {
  const acesso = await exigirUsuario().catch((erro: unknown) => {
    if (erro instanceof ErroAcesso) return erro;
    throw erro;
  });
  if (!(acesso instanceof ErroAcesso)) redirect("/");

  return (
    <main className="grid min-h-dvh bg-white lg:grid-cols-[48%_52%]">
      <section className="mx-auto flex w-full max-w-[540px] flex-col justify-between gap-12 px-7 py-9 sm:px-14 sm:py-14">
        <Marca />
        {acesso.status === 401 ? (
          <div>
            <h1 className="text-[38px] leading-tight font-bold tracking-[-.055em] sm:text-[44px]">Acesse sua conta</h1>
            <p className="mt-3 leading-6 text-slate-600">Entre com seu e-mail e senha para continuar.</p>
            <Formulario />
          </div>
        ) : (
          <div className="grid gap-6">
            <h1 className="text-3xl font-bold">{acesso.message}</h1>
            <BotaoSair />
          </div>
        )}
        <p className="text-sm leading-6 text-slate-500">Precisa de acesso? Fale com o administrador da sua equipe.</p>
      </section>
      <div className="paisagem hidden lg:block" aria-hidden="true" />
    </main>
  );
}
