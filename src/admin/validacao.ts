import { campo, centavos, Invalido, tipos, ufs, validarId } from "../comercial/dados";

function obrigatorio(texto: string) {
  if (!texto || texto.length > 500) throw new Invalido("Confira os campos obrigatórios e o tamanho dos textos.");
  return texto;
}

function escolha(valor: string, opcoes: string[]) {
  if (!opcoes.includes(valor)) throw new Invalido("Escolha uma opção válida.");
  return valor;
}

function valor(texto: string) {
  try { return centavos(texto); }
  catch { throw new Invalido("Confira os valores em reais. Use vírgula para os centavos."); }
}

function percentual(texto: string) {
  if (!/^\d+(,\d{1,2})?$/.test(texto) || valor(texto) > 2147483647)
    throw new Invalido("Informe um percentual com até duas casas decimais.");
  return valor(texto);
}

function ordem(texto: string) {
  if (!/^\d+$/.test(texto) || Number(texto) > 2147483647) throw new Invalido("Informe uma ordem inteira não negativa.");
  return Number(texto);
}

function data(texto: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto) || Number.isNaN(Date.parse(texto)) ||
    new Date(texto).toISOString().slice(0,10) !== texto) throw new Invalido("Data inválida.");
  return texto;
}

function lista(f: FormData, nome: string) {
  const itens = f.getAll(nome).map(v => obrigatorio(typeof v === "string" ? v.trim() : ""));
  if (new Set(itens).size !== itens.length) throw new Invalido("Seleção repetida.");
  return itens;
}

export function configuracao(modulo: string, f: FormData) {
  const ler = (nome: string) => campo(f,nome);
  const id = ler("id") || null;
  if (modulo === "faixas") {
    const de = valor(ler("de")), ate = valor(ler("ate"));
    if (de > ate) throw new Invalido("O limite inferior supera o superior.");
    const tipo = escolha(ler("participacao_tipo"), ["percentual","fixa"]);
    const mensalidades = lista(f,"planos").filter(p => ler("mensal:"+p))
      .map(plano_id => ({plano_id, valor_centavos:valor(ler("mensal:"+plano_id))}));
    if (!mensalidades.length) throw new Invalido("Informe ao menos uma mensalidade.");
    return {
      id:id && validarId(id), tabela_id:obrigatorio(ler("tabela")), categoria_id:obrigatorio(ler("categoria")),
      fipe_de_centavos:de, fipe_ate_centavos:ate, adesao_centavos:ler("adesao") ? valor(ler("adesao")) : null,
      participacao_tipo:tipo, participacao_centavos:tipo === "fixa" ? valor(ler("participacao")) : null,
      participacao_bps:tipo === "percentual" ? percentual(ler("participacao")) : null,
      cobra_rastreador:f.has("rastreador"), mensalidades,
    };
  }
  if (modulo === "composicao") {
    const atende = f.has("atende");
    if (!atende && !f.has("remover")) throw new Invalido("Marque o atendimento ou confirme a remoção da composição.");
    const servicos = atende ? lista(f,"servicos").map(servico_id => ({
      servico_id, ordem:ordem(ler("ordem:"+servico_id)), detalhe:ler("detalhe:"+servico_id) || null,
    })) : [];
    if (new Set(servicos.map(s=>s.ordem)).size !== servicos.length)
      throw new Invalido("Use ordens diferentes para os serviços selecionados.");
    const adicionais = atende ? lista(f,"adicionais").map((adicional_id,ordem) => ({
      adicional_id, ordem, preco_centavos:valor(ler("preco:"+adicional_id)),
    })) : [];
    return { id:obrigatorio(id ?? ""), regional_id:obrigatorio(ler("regional")), atende, servicos, adicionais };
  }
  const nome = obrigatorio(ler("nome"));
  const descricao = ler("descricao") || null;
  switch (modulo) {
    case "regionais": return {id,nome,ufs:lista(f,"ufs").map(uf=>escolha(uf,ufs))};
    case "bases": return {id,nome,publico:escolha(ler("publico"),["interno","externo"]),regionais:lista(f,"regionais")};
    case "servicos": return {id,nome,tipo:obrigatorio(ler("tipo")),descricao};
    case "adicionais": return {id,nome,preco_centavos:valor(ler("preco"))};
    case "planos": return {id,nome,descricao,ordem:ordem(ler("ordem")),tipo_veiculo:escolha(ler("tipo"),Object.keys(tipos))};
    case "tabelas": {
      const inicio = data(ler("inicio")), fim = ler("fim") ? data(ler("fim")) : null;
      if (fim && fim < inicio) throw new Invalido("O fim da vigência antecede o início.");
      return {id,nome,vigente_de:inicio,vigente_ate:fim,adesao_padrao_centavos:valor(ler("adesao")),
        ...(!id && {regional_id:obrigatorio(ler("regional")),lista_id:obrigatorio(ler("lista"))})};
    }
    default: throw new Invalido("Operação inválida.");
  }
}

export function perfil(f: FormData, ator: string) {
  const id = campo(f,"id");
  const papel = escolha(campo(f,"papel"),["administrador","vendedor"]);
  const ativo = f.has("ativo");
  const whatsapp = campo(f,"whatsapp").replace(/[\s().-]/g,"") || null;
  const base_id = campo(f,"base") || null;
  if (id && validarId(id).toLowerCase() === ator.toLowerCase() && (!ativo || papel !== "administrador"))
    throw new Invalido("Preserve seu próprio acesso administrativo.");
  if (whatsapp && !/^\+[1-9]\d{7,14}$/.test(whatsapp)) throw new Invalido("Informe o WhatsApp com + e código do país.");
  if (papel === "vendedor" && (!base_id || !whatsapp)) throw new Invalido("Vendedor precisa de base e WhatsApp.");
  return {nome:obrigatorio(campo(f,"nome")), papel, ativo, whatsapp, base_id};
}
