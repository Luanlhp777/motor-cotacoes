-- Após 007 ou 008, em sessão de manutenção com visibilidade do controle.
begin transaction isolation level repeatable read read only;
select count(*) as linhas_esperado_1, min(versao) as versao, max(atualizada_em) as atualizada_em,
  bool_and(obrigatoria) as exige_versao
from cotacao_privado.versao_catalogo;

-- Esperado: nenhuma lacuna nos 68 gatilhos de instrução.
with alvos as (
  select unnest(array['regionais','regionais_ufs','bases','bases_regionais','categorias',
    'listas_de_veiculos','marcas_por_lista','servicos','adicionais','conflitos_adicionais',
    'planos','planos_regionais','planos_servicos','planos_adicionais','tabelas','faixas','mensalidades']) as tabela
), eventos(evento,mascara) as (values ('insert',4),('update',16),('delete',8),('truncate',32))
select tabela, evento from alvos cross join eventos
where not exists (
  select 1 from pg_trigger t where t.tgrelid = to_regclass('public.'||tabela)
    and t.tgfoid = 'cotacao_privado.avancar_catalogo()'::regprocedure
    and t.tgenabled in ('O','A') and t.tgtype = mascara
);

-- Esperado: somente a assinatura original de emissão, restrita ao serviço.
select p.oid::regprocedure as assinatura, p.prosecdef,
  has_function_privilege('anon',p.oid,'execute') as anon,
  has_function_privilege('authenticated',p.oid,'execute') as autenticado,
  has_function_privilege('service_role',p.oid,'execute') as servico
from pg_proc p where p.pronamespace='public'::regnamespace
  and p.proname in ('emitir_cotacao','catalogo_cotacao','catalogo_cotacao_versionado');

select papel,
  has_any_column_privilege(papel,'cotacao_privado.versao_catalogo','select,insert,update')
    or has_table_privilege(papel,'cotacao_privado.versao_catalogo','delete,truncate') as acesso_direto,
  has_any_column_privilege(papel,'public.cotacoes','insert') as insercao_direta
from unnest(array['anon','authenticated','service_role']) as papeis(papel);

select count(*) as retratos_com_campo_tecnico from public.cotacoes where retrato ? '_versao_catalogo';
commit;
