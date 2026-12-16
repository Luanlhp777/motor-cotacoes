-- KF-012. Compatível com 8ada5be até a ativação da 008.
begin;
set local lock_timeout = '2s';

create table cotacao_privado.versao_catalogo (
  id smallint primary key check (id = 1),
  versao bigint not null check (versao > 0),
  atualizada_em timestamptz not null default clock_timestamp(),
  obrigatoria boolean not null default false
);
alter table cotacao_privado.versao_catalogo enable row level security;
revoke all on cotacao_privado.versao_catalogo from public, anon, authenticated, service_role;
insert into cotacao_privado.versao_catalogo(id, versao) values (1, 1);

-- Uma vez por instrução com linhas afetadas. Não invalidar em UPDATE/DELETE
-- sem linhas visíveis sob RLS. TRUNCATE e SET campo=campo são conservadores.
create function cotacao_privado.avancar_catalogo() returns trigger
language plpgsql security definer set search_path = '' set lock_timeout = '750ms' as $$
begin
  if tg_table_schema <> 'public' or tg_level <> 'STATEMENT' or tg_when <> 'AFTER' then
    raise exception 'Contexto de catálogo inválido' using errcode = '42501';
  end if;
  if tg_op <> 'TRUNCATE' then
    if not exists (select 1 from afetadas) then return null; end if;
  end if;
  update cotacao_privado.versao_catalogo
    set versao = versao + 1, atualizada_em = clock_timestamp() where id = 1;
  if not found then
    raise exception 'Controle do catálogo indisponível' using errcode = 'P3003';
  end if;
  return null;
end;
$$;
revoke all on function cotacao_privado.avancar_catalogo() from public, anon, authenticated, service_role;

-- PostgreSQL exige um evento por gatilho quando há tabela de transição.
do $$
declare
  alvo text;
  evento text;
begin
  foreach alvo in array array[
    'regionais','regionais_ufs','bases','bases_regionais','categorias',
    'listas_de_veiculos','marcas_por_lista','servicos','adicionais','conflitos_adicionais',
    'planos','planos_regionais','planos_servicos','planos_adicionais','tabelas','faixas','mensalidades'
  ] loop
    foreach evento in array array['insert','update','delete','truncate'] loop
      execute format('create trigger %I after %s on public.%I %s
        for each statement execute function cotacao_privado.avancar_catalogo()',
        'catalogo_' || evento, evento, alvo,
        case evento when 'truncate' then '' when 'delete' then 'referencing old table as afetadas'
          else 'referencing new table as afetadas' end);
    end loop;
  end loop;
end;
$$;

-- Só o escalar exige acesso ao esquema privado. A consulta comercial mantém a RLS.
create function cotacao_privado.ler_versao_catalogo() returns text
language sql stable security definer set search_path = '' as $$
  select versao::text from cotacao_privado.versao_catalogo
  where id = 1 and cotacao_privado.papel_atual() is not null
$$;
revoke all on function cotacao_privado.ler_versao_catalogo() from public, anon, authenticated, service_role;
grant execute on function cotacao_privado.ler_versao_catalogo() to authenticated;

-- Ambas as funções STABLE compartilham o snapshot da mesma instrução SQL.
create function public.catalogo_cotacao_versionado() returns jsonb
language sql stable security invoker set search_path = '' as $$
  with leitura as materialized (
    select cotacao_privado.ler_versao_catalogo() as versao, public.catalogo_cotacao() as catalogo
  )
  select jsonb_build_object('versao_catalogo', versao, 'catalogo', catalogo)
  from leitura where versao is not null and catalogo is not null
$$;
revoke all on function public.catalogo_cotacao_versionado() from public, anon, authenticated, service_role;
grant execute on function public.catalogo_cotacao_versionado() to authenticated;

-- Mesmo ponto de entrada, sem sobrecarga ou cópia da função antiga.
create or replace function public.emitir_cotacao(
  p_negociacao_id uuid,
  p_vendedor_id uuid,
  p_resultado jsonb
) returns table (cotacao_id uuid, numero bigint, token_proposta uuid)
language plpgsql security definer set search_path = '' as $$
declare
  esperada text := p_resultado->>'_versao_catalogo';
  controle cotacao_privado.versao_catalogo%rowtype;
  dados_comerciais jsonb;
  situacao public.status_cotacao;
begin
  if (jsonb_typeof(p_resultado) = 'object'
      and p_resultado->>'status' in ('ok', 'fora_da_tabela')) is not true then
    raise exception 'Resultado não emissível.' using errcode = '22023';
  end if;
  situacao := (p_resultado->>'status')::public.status_cotacao;

  -- Recusar JSON null, números e representações ambíguas. Nunca converter entrada para bigint.
  if p_resultado ? '_versao_catalogo' and
    (jsonb_typeof(p_resultado->'_versao_catalogo') <> 'string'
     or esperada !~ '^[1-9][0-9]{0,18}$') then
    raise exception 'Versão inválida' using errcode = 'P3003';
  end if;

  -- Seleciona apenas os campos de apresentação. Mantém as linhas estáveis até o commit.
  select jsonb_build_object(
    'cliente', jsonb_build_object('nome', c.nome),
    'vendedor', jsonb_build_object('nome', p.nome, 'whatsapp', p.whatsapp)
  ) into dados_comerciais
  from public.negociacoes n
  join public.clientes c on c.id = n.cliente_id and c.vendedor_id = n.vendedor_id
  join public.perfis p on p.id = n.vendedor_id
  where n.id = p_negociacao_id and n.vendedor_id = p_vendedor_id
    and p.ativo and p.papel = 'vendedor' and p.base_id = p_resultado->>'base'
  for share of n, c, p;

  if not found then
    raise exception 'Negociação, vendedor ou base incompatível.' using errcode = '42501';
  end if;

  insert into public.cotacoes as q (negociacao_id, vendedor_id, data, status, retrato)
  values (p_negociacao_id, p_vendedor_id, (p_resultado->>'data')::date,
          situacao, (p_resultado - '_versao_catalogo') || dados_comerciais)
  returning q.id, q.numero into cotacao_id, numero;

  if situacao = 'ok' then
    insert into public.propostas as pr (cotacao_id, vendedor_id)
    values (cotacao_id, p_vendedor_id)
    returning pr.token into token_proposta;
  end if;
  -- Última operação de banco: nenhum bloqueio comercial depois deste ponto.
  -- Não esperar por quem já detém o contador e pode precisar das nossas linhas.
  begin
    select * into controle from cotacao_privado.versao_catalogo where id = 1 for share nowait;
  exception when lock_not_available then
    raise exception 'Catálogo em atualização' using errcode = 'P3003';
  end;
  if controle.versao is null or (esperada is null and controle.obrigatoria)
     or (esperada is not null and esperada <> controle.versao::text) then
    raise exception 'Versão do catálogo indisponível ou divergente' using errcode = 'P3003';
  end if;
  return next;
end;
$$;

revoke all on function public.emitir_cotacao(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.emitir_cotacao(uuid, uuid, jsonb) to service_role;

commit;
