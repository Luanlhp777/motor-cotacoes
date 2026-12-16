export type TipoVeiculo = "carro" | "moto" | "caminhao";

export interface Veiculo {
  tipo: TipoVeiculo;
  marca: string;
  modelo: string;
  ano_modelo?: number | null;
  valor_fipe_centavos: number;
  uf?: string | null;
  placa?: string;
}

export interface EntradaCotacao extends Veiculo {
  data: string;
  base: string;
  plano?: string | null;
  adicionais?: Record<string, string[]>;
  adesoes?: Record<string, number>;
  cupom_pct?: number | null;
}

interface Item {
  id: string;
  nome: string;
}

export interface Categoria extends Item {
  tipo_veiculo: TipoVeiculo;
  desempate: number;
}

export interface Marca {
  marca: string;
  ano_minimo: number | null;
  familias: string[];
  versoes: string[];
}

export interface Faixa {
  categoria: string;
  fipe_de_centavos: number;
  fipe_ate_centavos: number;
  adesao_centavos: number | null;
  participacao: { tipo: "fixa"; centavos: number } | { tipo: "percentual"; bps: number };
  cobra_rastreador: boolean;
  mensalidades: Record<string, number>;
}

export interface Tabela extends Item {
  regional: string;
  vigente_de: string;
  vigente_ate: string | null;
  lista_de_veiculos: string;
  teto_centavos: Record<string, number>;
  adesao_padrao_centavos: number;
  faixas: Faixa[];
}

export interface Plano extends Item {
  tipo_veiculo: TipoVeiculo;
  ordem: number;
  regionais: string[];
  composicao: Record<string, {
    servicos: { servico: string; detalhe?: string }[];
    adicionais: { adicional: string; preco_centavos: number }[];
  }>;
}

export interface Catalogo {
  regionais: (Item & { ufs: string[] })[];
  bases: (Item & { regionais: string[] })[];
  categorias: Categoria[];
  listas_de_veiculos: Record<string, Record<string, Marca[]>>;
  servicos: Item[];
  adicionais: (Item & { preco_centavos: number; conflita_com: string[] })[];
  planos: Plano[];
  tabelas: Tabela[];
}

export interface PlanoCotado {
  plano: string;
  nome: string;
  selecionado: boolean;
  servicos: string[];
  qtd_servicos: number;
  adicionais: (Item & { preco_centavos: number; marcado: boolean })[];
  adicionais_marcados: string[];
  adicionais_centavos: number;
  mensalidade_original_centavos: number;
  cupom_pct: number | null;
  mensalidade_final_centavos: number;
  adesao_original_centavos: number;
  adesao_final_centavos: number;
}

export type CodigoErro =
  | "entrada_invalida" | "base_inexistente" | "uf_obrigatoria"
  | "uf_sem_regional" | "regional_fora_da_base" | "sem_tabela_vigente"
  | "sem_plano_na_faixa" | "plano_indisponivel" | "adicionais_conflitantes"
  | "catalogo_invalido";

export interface ErroCotacao {
  status: "erro";
  codigo: CodigoErro;
  mensagem: string;
}

interface Contexto {
  data: string;
  valida_ate: string;
  base: string;
  veiculo: Veiculo;
  regional: string;
  tabela: string;
  nome_regional: string;
  nome_tabela: string;
}

export interface ForaDaTabela extends Contexto {
  status: "fora_da_tabela";
  categoria: string | null;
  motivo: "nao_coberto" | "ano_nao_coberto" | "sem_faixa" | "acima_do_teto";
  teto_centavos: number | null;
  cobre_desde: number | null;
  planos: [];
}

export interface Cotacao extends Contexto {
  status: "ok";
  categoria: string;
  faixa: [number, number];
  participacao: {
    tipo: "fixa" | "percentual";
    bps: number | null;
    valor_centavos: number;
  };
  cobra_rastreador: boolean;
  adesao_original_centavos: number;
  adesao_final_centavos: number;
  planos: PlanoCotado[];
}

export type ResultadoCotacao = ErroCotacao | ForaDaTabela | Cotacao;

// A emissão fornecerá os metadados sem depender de relógio ou sequência no cálculo.
export type RegistroCotacao = (Cotacao | ForaDaTabela) & {
  numero: number;
  emitida_em: string;
  cotado_por: string;
};
