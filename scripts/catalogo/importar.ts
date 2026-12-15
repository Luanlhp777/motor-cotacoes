import { isDeepStrictEqual } from "node:util";
import { calcularCotacao, type Catalogo } from "../../src/domain/cotacao";
import { carregarCatalogo, type Consulta } from "../../src/infra/catalogo/postgres";
import { separarLinhas, type Documento } from "./linhas";

export class FalhaCarga extends Error {}

// Somente relações sem coluna de posição são comparadas como conjuntos.
// Preserva a ordem de serviços, adicionais da composição, famílias e versões.
function canonico(c: Catalogo): Catalogo {
  const porId = <T extends { id: string }>(itens: T[]) =>
    [...itens].sort((a, b) => a.id.localeCompare(b.id));
  const listas = structuredClone(c.listas_de_veiculos);
  for (const categorias of Object.values(listas)) {
    for (const marcas of Object.values(categorias)) {
      marcas.sort((a, b) => a.marca.localeCompare(b.marca));
    }
  }
  return {
    regionais: porId(c.regionais).map(r => ({ ...r, ufs: [...r.ufs].sort() })),
    bases: porId(c.bases).map(b => ({ ...b, regionais: [...b.regionais].sort() })),
    categorias: porId(c.categorias),
    listas_de_veiculos: listas,
    servicos: porId(c.servicos),
    adicionais: porId(c.adicionais).map(a => ({ ...a, conflita_com: [...a.conflita_com].sort() })),
    planos: porId(c.planos).map(p => ({ ...p, regionais: [...p.regionais].sort() })),
    tabelas: porId(c.tabelas).map(t => ({
      ...t, vigente_ate: t.vigente_ate || null,
      faixas: [...t.faixas].sort((a, b) => a.categoria.localeCompare(b.categoria)
        || a.fipe_de_centavos - b.fipe_de_centavos),
    })),
  };
}

function confere(obtido: unknown, esperado: unknown): boolean {
  if (Array.isArray(esperado)) {
    return Array.isArray(obtido) && obtido.length === esperado.length
      && esperado.every((item, i) => confere(obtido[i], item));
  }
  if (esperado && typeof esperado === "object") {
    return !!obtido && typeof obtido === "object" && !Array.isArray(obtido)
      && Object.entries(esperado).every(([k, v]) =>
        Object.hasOwn(obtido, k) && confere((obtido as Record<string, unknown>)[k], v));
  }
  return obtido === esperado;
}

function parseDocumento(texto: string): Documento {
  const d: Documento = JSON.parse(texto, (_, valor) => {
    if (typeof valor === "number" && !Number.isSafeInteger(valor)) {
      throw new FalhaCarga("Número fracionário ou fora do intervalo seguro.");
    }
    return valor;
  });
  const casos = d.casos_de_conferencia.casos;
  const ids = new Set(casos.map(c => c.id));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.versao) || casos.length !== 10 || ids.size !== 10
      || casos.some(c => typeof c.id !== "string" || !/^P(0[1-9]|10)$/.test(c.id)
        || !["ok", "fora_da_tabela"].includes(String(c.esperado?.status)))) {
    throw new FalhaCarga("Versão ou conjunto P01 a P10 inválido.");
  }
  return d;
}

interface Contagem { tabela: string; esperada: number; obtida: number }

// A conexão deve ser exclusiva durante toda a execução, nunca um pool.
export async function importarCatalogo(db: Consulta, texto: string) {
  const documento = parseDocumento(texto);
  const lotes = separarLinhas(documento);
  const contagens: Contagem[] = [];
  await db.query("BEGIN");
  try {
    const acesso = await db.query(`
      select 1 from pg_catalog.pg_class
      where oid = 'cotacao_privado.importacoes'::regclass
        and relowner = current_user::regrole and current_user <> 'service_role'`);
    if (!acesso.rows.length) throw new FalhaCarga("A conexão exige o proprietário da migration.");

    // A PK arbitra também duas tentativas concorrentes da mesma versão.
    const registro = await db.query(`
      insert into cotacao_privado.importacoes (versao, documento) values ($1::date, $2::jsonb)
      on conflict (versao) do nothing returning versao`, [documento.versao, texto]);
    if (!registro.rows.length) throw new FalhaCarga("Versão já importada.");

    const tabelas = Object.keys(lotes);
    // Carga inicial apenas. Impede escrita concorrente sem bloquear consultas comuns.
    await db.query("lock table " + tabelas.map(t => "public." + t).join(", ")
      + " in share row exclusive mode");
    const ocupadas = await db.query(tabelas.map(t =>
      `select 1 where exists (select from public.${t})`).join(" union all "));
    if (ocupadas.rows.length) throw new FalhaCarga("Catálogo ou funil já populado.");

    for (const [tabela, linhas] of Object.entries(lotes)) {
      await db.query(`insert into public.${tabela}
        select * from jsonb_populate_recordset(null::public.${tabela}, $1::jsonb)`,
        [JSON.stringify(linhas)]);
    }
    const arquivo = await db.query(`select 1 from cotacao_privado.importacoes
      where versao = $1::date and documento = $2::jsonb`, [documento.versao, texto]);
    if (arquivo.rows.length !== 1) throw new FalhaCarga("Documento privado divergente.");
    contagens.push({ tabela: "cotacao_privado.importacoes", esperada: 1, obtida: arquivo.rows.length });
    for (const [tabela, linhas] of Object.entries(lotes)) {
      const { rows } = await db.query(`select count(*)::int as total from public.${tabela}`);
      const { total } = rows[0] as { total: number };
      if (total !== linhas.length) throw new FalhaCarga("Contagem divergente em " + tabela);
      contagens.push({ tabela, esperada: linhas.length, obtida: total });
    }

    const etapas = await db.query("select id, nome, ordem, desfecho from public.etapas_funil order by ordem");
    if (!isDeepStrictEqual(etapas.rows, lotes.etapas_funil)) {
      throw new FalhaCarga("Etapas do funil divergentes.");
    }
    const catalogo = await carregarCatalogo(db);
    if (!isDeepStrictEqual(canonico(catalogo), canonico(documento))) {
      throw new FalhaCarga("Catálogo reconstruído divergente.");
    }
    const casos = documento.casos_de_conferencia.casos;
    for (const { id, entrada, esperado } of casos) {
      if (!confere(calcularCotacao(entrada, catalogo), esperado)) {
        throw new FalhaCarga("Divergência no caso " + id);
      }
    }
    await db.query("COMMIT");
    return { contagens, casos: casos.map(c => c.id) };
  } catch (erro) {
    await db.query("ROLLBACK");
    throw erro;
  }
}
