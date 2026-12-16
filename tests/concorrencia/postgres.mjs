import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync, unlinkSync, writeFileSync, existsSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import pg from "pg";

// Nenhuma URL externa, serviço instalado ou cluster preexistente é aceito.
export async function comPostgres(executar) {
  const bin = process.argv[2] ?? "C:/Users/User/tools/pgsql/bin";
  const host = "127.0.0.1";
  const user = "teste_kf012";
  const password = randomBytes(32).toString("hex");
  const env = Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^PG/i.test(k)));
  const executarLocal = (nome,args) => execFileSync(join(bin,nome),args,{
    env, windowsHide:true, encoding:"utf8", timeout:60000,
    // O postgres iniciado pelo pg_ctl no Windows pode manter os pipes abertos.
    stdio:nome==="pg_ctl" ? "ignore" : "pipe",
  });
  const versao = executarLocal("postgres",["--version"]).trim();
  if (!versao.endsWith(" 17.12")) throw new Error("É necessário PostgreSQL 17.12");
  const porta = createServer();
  await new Promise((ok,falha)=>porta.once("error",falha).listen(0,host,ok));
  const port = porta.address().port;
  await new Promise(ok=>porta.close(ok));
  const pai = realpathSync(tmpdir());
  const pasta = mkdtempSync(join(pai,"kartflux-pg-"));
  const dados = join(pasta,"data");
  const senha = join(pasta,"inicial");
  const sessoes = [];
  function conferirPasta() {
    if (realpathSync(pasta)!==pasta || dirname(pasta)!==pai || !basename(pasta).startsWith("kartflux-pg-")
        || (existsSync(dados) && realpathSync(dados)!==dados)) throw new Error("Diretório temporário divergente");
  }
  try {
    writeFileSync(senha,password+"\n",{flag:"wx",mode:0o600});
    executarLocal("initdb",["-D",dados,"-U",user,"--pwfile="+senha,"-A","scram-sha-256",
      "--no-locale","-E","UTF8","--no-sync"]);
    unlinkSync(senha);
    conferirPasta();
    executarLocal("pg_ctl",["-D",dados,"-l",join(pasta,"postgres.log"),"-o","-h "+host+" -p "+port,"-w","start"]);
    for (const nome of ["A","B"]) {
      const client = new pg.Client({host,port,user,password,database:"postgres",ssl:false,
        application_name:"kf012-"+nome,connectionTimeoutMillis:5000,
        options:"-c statement_timeout=20000 -c idle_in_transaction_session_timeout=30000"});
      await client.connect();
      sessoes.push(client);
      const {rows:[info]} = await client.query("select current_setting('data_directory') pasta, current_setting('listen_addresses') host, host(inet_server_addr()) endereco, current_setting('server_version_num') versao");
      if (realpathSync(info.pasta)!==dados || info.host!==host || info.endereco!==host || info.versao!=="170012")
        throw new Error("Instância local inesperada");
    }
    if (sessoes[0].processID===sessoes[1].processID) throw new Error("Sessões não independentes");
    console.log(versao,host,"PIDs",...sessoes.map(c=>c.processID));
    await executar(...sessoes);
  } finally {
    await Promise.allSettled(sessoes.map(c=>c.end()));
    conferirPasta();
    const pid = join(dados,"postmaster.pid");
    if (existsSync(pid)) executarLocal("pg_ctl",["-D",dados,"-w","-m","fast","stop"]);
    if (existsSync(pid)) throw new Error("Instância não encerrada");
    rmSync(pasta,{recursive:true,maxRetries:5});
    console.log("Instância temporária encerrada e removida");
  }
}
