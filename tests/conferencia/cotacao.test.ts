import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { calcularCotacao, type Catalogo, type EntradaCotacao } from "../../src/domain/cotacao";

interface Caso {
  id: string;
  titulo: string;
  entrada: EntradaCotacao;
  esperado: Record<string, unknown>;
}

const dados: Catalogo & { casos_de_conferencia: { casos: Caso[] } } =
  JSON.parse(readFileSync("reference/dados.json", "utf8"));
const { casos_de_conferencia: { casos }, ...catalogo } = dados;

test.each(casos)("$id — $titulo", ({ entrada, esperado }) => {
  // Compara também o tamanho e a ordem das listas. O retrato inclui campos extras.
  expect(calcularCotacao(entrada, catalogo)).toMatchObject(esperado);
});
