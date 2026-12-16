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
    <main className="acesso">
      <section className="paisagem">
        <Marca escura/>
        <p>Tecnologia que<br/><strong>acelera negócios.</strong></p>
      </section>
      <section className="entrada">
        {acesso.status === 401 ? (
          <div>
            <p className="rotulo">Portal comercial</p>
            <h1>Acesse sua conta</h1>
            <p className="mt-3 leading-6 text-slate-600">Entre com seu e-mail e senha para continuar.</p>
            <Formulario />
          </div>
        ) : (
          <div className="grid gap-6">
            <h1 className="text-3xl font-bold">{acesso.message}</h1>
            <BotaoSair />
          </div>
        )}
        <p className="suporte">Precisa de acesso? Fale com o administrador da sua equipe.</p>
      </section>
    </main>
  );
}
