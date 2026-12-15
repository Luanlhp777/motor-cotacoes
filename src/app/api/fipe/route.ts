import { exigirVendedor, ErroAcesso } from "../../../lib/auth/acesso";
import { consultarFipe, FalhaFipe } from "../../../comercial/fipe";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    await exigirVendedor();
    return Response.json(await consultarFipe(new URL(request.url).searchParams), { headers });
  } catch (erro) {
    const falha = erro instanceof FalhaFipe || erro instanceof ErroAcesso
      ? erro : new FalhaFipe(503, "Consulta indisponível.");
    return Response.json({ erro: falha.message }, { status: falha.status, headers });
  }
}
