import type { TipoVeiculo } from "../domain/cotacao";

export const tipos = { carro: "Carro", moto: "Moto", caminhao: "Caminhão" };
export const ufs = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");
export const etapas = ["novo_lead", "cotacao", "em_negociacao", "venda", "perdida"];
export type Etapa = { id: string; nome: string; ordem: number; desfecho: string | null };
export type Cliente = { id: string; nome: string; email: string; celular: string };
export type Veiculo = {
  id: string; cliente_id: string; placa: string; tipo: TipoVeiculo; marca: string; modelo: string;
  ano_modelo: number | null; valor_fipe_centavos: number; uf: string | null;
};
export type Negociacao = {
  id: string; criada_em: string; etapa_id: string; cliente: Cliente; veiculo: Veiculo;
};

export class Invalido extends Error {}

export function campo(form: FormData, nome: string): string {
  const item = form.get(nome);
  return typeof item === "string" ? item.trim() : "";
}

export function validarId(id: string): string {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) {
    throw new Invalido("Selecione um registro válido.");
  }
  return id;
}

export function lerCliente(form: FormData): Omit<Cliente, "id"> {
  const nome = campo(form, "nome").replace(/\s+/g, " ");
  const email = campo(form, "email").toLowerCase();
  const celular = campo(form, "celular").replace(/[\s().-]/g, "").replace(/^\+?55(?=\d{11}$)/, "");
  if (nome.length < 2 || nome.length > 150 || !/\p{L}/u.test(nome)) {
    throw new Invalido("Informe o nome do cliente.");
  }
  if (!/^[1-9]\d9\d{8}$/.test(celular)) throw new Invalido("Informe o celular com DDD e nove dígitos.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Invalido("Informe um e-mail válido.");
  }
  return { nome, email, celular };
}

// Entrada em reais. Concatena a parte inteira e os centavos sem ponto flutuante.
export function centavos(texto: string): number {
  const valor = texto.trim().replace(/^R\$\s*/, "");
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(valor)) {
    throw new Invalido("Informe o valor FIPE em reais, por exemplo 42.500,00.");
  }
  const [reais, fracao = ""] = valor.split(",");
  const numero = Number(reais.replaceAll(".", "") + fracao.padEnd(2, "0"));
  if (!Number.isSafeInteger(numero)) throw new Invalido("Valor FIPE fora do limite.");
  return numero;
}

export function reais(valor: number): string {
  const digitos = String(valor).padStart(3, "0");
  return BigInt(digitos.slice(0, -2)).toLocaleString("pt-BR") + "," + digitos.slice(-2);
}

export function anoValido(ano: number): boolean {
  return Number.isInteger(ano) && ano >= 1886 && ano <= new Date().getFullYear() + 1;
}

export function lerVeiculo(form: FormData): Omit<Veiculo, "id" | "cliente_id"> {
  const placa = campo(form, "placa").toUpperCase().replace(/^([A-Z]{3})[- ]/, "$1");
  const tipo = campo(form, "tipo");
  const marca = campo(form, "marca");
  const modelo = campo(form, "modelo");
  const uf = campo(form, "uf").toUpperCase();
  const ano = campo(form, "ano_modelo");
  if (!/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(placa)) throw new Invalido("Confira a placa do veículo.");
  if (tipo !== "carro" && tipo !== "moto" && tipo !== "caminhao") throw new Invalido("Tipo de veículo inválido.");
  if (![marca, modelo].every(v => /[\p{L}\p{N}]/u.test(v)) || marca.length > 100 || modelo.length > 200) {
    throw new Invalido("Confira a marca e o modelo.");
  }
  if (!/^\d{4}$/.test(ano) || !anoValido(Number(ano))) throw new Invalido("Confira o ano-modelo.");
  if (!ufs.includes(uf)) throw new Invalido("Escolha uma UF de circulação válida.");
  return { placa, tipo, marca, modelo, uf, ano_modelo: Number(ano), valor_fipe_centavos: centavos(campo(form, "valor")) };
}

export function prepararNegociacao(form: FormData) {
  const cliente = campo(form, "cliente_id");
  const veiculo = campo(form, "veiculo_id");
  if (veiculo && !cliente) throw new Invalido("Selecione o proprietário do veículo.");
  return {
    p_cliente_id: cliente ? validarId(cliente) : null,
    p_veiculo_id: veiculo ? validarId(veiculo) : null,
    p_cliente: cliente ? null : lerCliente(form),
    p_veiculo: veiculo ? null : lerVeiculo(form),
  };
}
