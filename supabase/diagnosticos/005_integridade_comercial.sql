-- Executar antes da 005 com leitura de todas as carteiras. Somente contagens.
-- Uma mesma linha pode ter mais de uma incompatibilidade.
begin transaction isolation level repeatable read read only;

select count(*) as total_clientes,
  count(*) filter (where (char_length(nome) between 2 and 150 and nome ~ '[[:alpha:]]' and nome !~ '^[[:space:]]|[[:space:]]$|[[:space:]]{2}|[[:cntrl:]]') is not true) as nome_invalido,
  count(*) filter (where (celular ~ '^[1-9][0-9]9[0-9]{8}$') is not true) as celular_invalido,
  count(*) filter (where (char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$') is not true) as email_invalido
from public.clientes;

select count(*) as total_veiculos,
  count(*) filter (where (placa ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$') is not true) as placa_invalida,
  count(*) filter (where (char_length(marca) between 1 and 100 and marca ~ '[[:alnum:]]' and marca !~ '^[[:space:]]|[[:space:]]$') is not true) as marca_invalida,
  count(*) filter (where (char_length(modelo) between 1 and 200 and modelo ~ '[[:alnum:]]' and modelo !~ '^[[:space:]]|[[:space:]]$') is not true) as modelo_invalido,
  count(*) filter (where (ano_modelo is not null and ano_modelo between 1886 and extract(year from current_date) + 1) is not true) as ano_invalido,
  count(*) filter (where (uf is not null and uf in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS',
      'MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')) is not true) as uf_invalida
from public.veiculos;

-- A etapa atual não informa a etapa de criação. Não classificar vendas como erros.
select count(*) filter (where id = 'novo_lead') as etapas_iniciais,
  count(*) filter (where id in ('novo_lead','cotacao','em_negociacao','venda','perdida')) as etapas_previstas
from public.etapas_funil;

select count(*) as total_negociacoes,
  count(*) filter (where etapa_id not in ('novo_lead','cotacao','em_negociacao','venda','perdida')) as etapa_nao_prevista,
  count(*) filter (where criada_em > now()) as criacao_futura
from public.negociacoes;

commit;
