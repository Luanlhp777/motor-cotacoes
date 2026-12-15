import { readFile } from "node:fs/promises";
import { Client } from "pg";
import { FalhaCarga, importarCatalogo } from "./catalogo/importar";

async function executar(): Promise<void> {
  const url = process.env.CATALOGO_IMPORT_DATABASE_URL;
  if (!url) throw new FalhaCarga("Defina CATALOGO_IMPORT_DATABASE_URL para a carga administrativa.");
  const destino = new URL(url);
  if (!["postgres:", "postgresql:"].includes(destino.protocol) ||
      !destino.username || !destino.password || !destino.hostname ||
      destino.pathname.length < 2 || destino.search || destino.hash) {
    throw new FalhaCarga("Use uma URL PostgreSQL completa, sem parâmetros adicionais.");
  }
  const texto = await readFile("reference/dados.json", "utf8");
  const cliente = new Client({
    connectionString: url,
    ssl: { rejectUnauthorized: true },
    application_name: "importacao_inicial",
    connectionTimeoutMillis: 15000,
  });
  try {
    await cliente.connect();
    const resultado = await importarCatalogo(cliente, texto);
    console.table(resultado.contagens);
    console.log("Importação confirmada.", resultado.casos.join(", "));
  } finally {
    await cliente.end();
  }
}

executar().catch((erro: unknown) => {
  // Erros do PostgreSQL podem conter valores, trechos de SQL e dados de conexão.
  console.error(erro instanceof FalhaCarga ? erro.message : "Importação não confirmada. Verifique o acesso e a origem.");
  process.exitCode = 1;
});
