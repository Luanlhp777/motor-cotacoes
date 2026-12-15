import { anoValido, centavos } from "./dados";

export type Opcao = { code: string; name: string };
export type ResultadoFipe = { opcoes: Opcao[] } | { ano: number | null; valor: number; marca: string; modelo: string };
// 32000 identifica a condição zero km apenas na consulta da FIPE.
const codigoAno = /^(?:\d{4}|32000)-\d{1,2}$/;
export class FalhaFipe extends Error {
  constructor(readonly status: number, mensagem: string) { super(mensagem); }
}

export async function consultarFipe(params: URLSearchParams): Promise<ResultadoFipe> {
  const tipo = params.get("tipo");
  const marca = params.get("marca");
  const modelo = params.get("modelo");
  const ano = params.get("ano");
  if ((tipo !== "carro" && tipo !== "moto" && tipo !== "caminhao") ||
      (marca !== null && !/^\d{1,10}$/.test(marca)) ||
      (modelo !== null && (!marca || !/^\d{1,10}$/.test(modelo))) ||
      (ano !== null && (!modelo || !codigoAno.test(ano)))) {
    throw new FalhaFipe(400, "Seleção FIPE inválida.");
  }
  const rota = { carro: "cars", moto: "motorcycles", caminhao: "trucks" }[tipo];
  let url = "https://fipe.parallelum.com.br/api/v2/" + rota + "/brands";
  if (marca) url += "/" + marca + "/models";
  if (modelo) url += "/" + modelo + "/years";
  if (ano) url += "/" + ano;
  const signal = AbortSignal.timeout(8000);
  try {
    const resposta = await fetch(url, { signal, redirect: "error", next: { revalidate: 3600 } });
    if (resposta.status === 429) throw new FalhaFipe(429, "Limite de consultas FIPE atingido.");
    if (!resposta.ok) throw new Error();
    const dados = await resposta.json();
    if (!ano) {
      if (!Array.isArray(dados) || !dados.length) throw new Error();
      const opcoes = dados.map(({ code, name }) => {
        const padrao = modelo ? codigoAno : /^\d{1,10}$/;
        if (!padrao.test(String(code)) || typeof name !== "string" || !name.trim()) throw new Error();
        return { code: String(code), name };
      });
      return { opcoes };
    }
    const anoModelo = anoValido(dados.modelYear) ? dados.modelYear : null;
    if (!ano.startsWith("32000-") && anoModelo !== Number(ano.split("-")[0])) throw new Error();
    if (typeof dados.brand !== "string" || !dados.brand.trim() || typeof dados.model !== "string"
        || !dados.model.trim()
        || typeof dados.price !== "string" || !/^R\$\s*[\d.]+,\d{2}$/.test(dados.price)) throw new Error();
    return { ano: anoModelo, marca: dados.brand, modelo: dados.model, valor: centavos(dados.price) };
  } catch (erro) {
    if (erro instanceof FalhaFipe) throw erro;
    if (signal.aborted || (erro instanceof Error && ["TimeoutError", "AbortError"].includes(erro.name))) {
      throw new FalhaFipe(504, "O tempo de consulta à FIPE se esgotou.");
    }
    throw new FalhaFipe(502, "A FIPE não retornou dados válidos. Confira a seleção.");
  }
}
