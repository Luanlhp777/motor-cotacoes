-- PostgreSQL / Supabase. Executar como proprietário da migration.
begin;

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
set local search_path = pg_catalog, public, extensions;

create schema cotacao_privado;
revoke all on schema cotacao_privado from public, anon, authenticated;
grant usage on schema cotacao_privado to authenticated;

-- Limite superior exato também no Number do motor TypeScript.
create domain public.centavos as bigint
  check (value between 0 and 9007199254740991);
create type public.tipo_veiculo as enum ('carro', 'moto', 'caminhao');
create type public.papel_usuario as enum ('administrador', 'vendedor');
create type public.status_cotacao as enum ('ok', 'fora_da_tabela');

-- Origem integral para auditoria da importação futura, sem exposição pela Data API.
create table cotacao_privado.importacoes (
  versao date primary key,
  recebido_em timestamptz not null default now(),
  documento jsonb not null check (jsonb_typeof(documento) = 'object')
);
alter table cotacao_privado.importacoes enable row level security;
revoke all on cotacao_privado.importacoes from public, anon, authenticated, service_role;

create table public.regionais (
  id text primary key,
  nome text not null check (btrim(nome) <> '')
);
create table public.regionais_ufs (
  uf text primary key check (uf ~ '^[A-Z]{2}$'),
  regional_id text not null references public.regionais
);
create index regionais_ufs_regional on public.regionais_ufs (regional_id);

create table public.bases (
  id text primary key,
  nome text not null,
  publico text not null check (publico in ('interno', 'externo'))
);
create table public.bases_regionais (
  base_id text references public.bases,
  regional_id text references public.regionais,
  primary key (base_id, regional_id)
);
create index bases_por_regional on public.bases_regionais (regional_id);

create table public.perfis (
  id uuid primary key references auth.users(id) on delete restrict,
  nome text not null check (btrim(nome) <> ''),
  papel public.papel_usuario not null default 'vendedor',
  base_id text references public.bases,
  ativo boolean not null default true,
  whatsapp text check (whatsapp ~ '^[+][1-9][0-9]{7,14}$'),
  check (papel <> 'vendedor' or (base_id is not null and whatsapp is not null))
);
create index perfis_base on public.perfis (base_id);

create table public.categorias (
  id text primary key,
  nome text not null,
  tipo_veiculo public.tipo_veiculo not null,
  desempate integer not null check (desempate >= 0),
  unique (tipo_veiculo, desempate)
);
create table public.listas_de_veiculos (
  id text primary key
);
create table public.marcas_por_lista (
  lista_id text references public.listas_de_veiculos,
  categoria_id text references public.categorias,
  marca text check (btrim(marca) <> ''),
  ano_minimo integer check (ano_minimo > 0),
  familias text[] not null default '{}',
  versoes text[] not null default '{}',
  primary key (lista_id, categoria_id, marca),
  check (array_position(familias, null) is null and array_position(versoes, null) is null)
);
create index marcas_categoria on public.marcas_por_lista (categoria_id);

create table public.servicos (
  id text primary key,
  nome text not null,
  tipo text not null,
  descricao text
);
create table public.adicionais (
  id text primary key,
  nome text not null,
  preco_centavos public.centavos not null
);
create table public.conflitos_adicionais (
  adicional_id text references public.adicionais,
  conflita_com text references public.adicionais,
  primary key (adicional_id, conflita_com),
  check (adicional_id <> conflita_com)
);
create index conflitos_destino on public.conflitos_adicionais (conflita_com);

create table public.planos (
  id text primary key,
  nome text not null,
  descricao text,
  tipo_veiculo public.tipo_veiculo not null,
  ordem integer not null check (ordem >= 0)
);
create table public.planos_regionais (
  plano_id text references public.planos,
  regional_id text references public.regionais,
  primary key (plano_id, regional_id)
);
create index planos_por_regional on public.planos_regionais (regional_id);
create table public.planos_servicos (
  plano_id text,
  regional_id text,
  ordem integer check (ordem >= 0),
  servico_id text not null references public.servicos,
  detalhe text,
  primary key (plano_id, regional_id, ordem),
  foreign key (plano_id, regional_id) references public.planos_regionais on delete cascade
);
create index planos_por_servico on public.planos_servicos (servico_id);
create table public.planos_adicionais (
  plano_id text,
  regional_id text,
  adicional_id text references public.adicionais,
  ordem integer not null check (ordem >= 0),
  preco_centavos public.centavos not null,
  primary key (plano_id, regional_id, adicional_id),
  unique (plano_id, regional_id, ordem),
  foreign key (plano_id, regional_id) references public.planos_regionais on delete cascade
);
create index planos_por_adicional on public.planos_adicionais (adicional_id);

create table public.tabelas (
  id text primary key,
  nome text not null,
  regional_id text not null references public.regionais,
  lista_id text not null references public.listas_de_veiculos,
  vigente_de date not null,
  vigente_ate date,
  adesao_padrao_centavos public.centavos not null,
  check (vigente_ate is null or vigente_ate >= vigente_de),
  unique (regional_id, vigente_de)
);
create index tabelas_lista on public.tabelas (lista_id);

create table public.faixas (
  id uuid primary key default gen_random_uuid(),
  tabela_id text not null references public.tabelas on delete cascade,
  categoria_id text not null references public.categorias,
  fipe_de_centavos public.centavos not null,
  fipe_ate_centavos public.centavos not null,
  adesao_centavos public.centavos,
  participacao_tipo text not null,
  participacao_centavos public.centavos,
  participacao_bps integer check (participacao_bps >= 0),
  cobra_rastreador boolean not null,
  check (fipe_de_centavos <= fipe_ate_centavos),
  check (
    (participacao_tipo = 'fixa' and participacao_centavos is not null and participacao_bps is null)
    or (participacao_tipo = 'percentual' and participacao_bps is not null and participacao_centavos is null)
  ),
  exclude using gist (
    tabela_id with =, categoria_id with =,
    int8range(fipe_de_centavos, fipe_ate_centavos, '[]') with &&
  )
);
create index faixas_por_tabela on public.faixas (tabela_id, categoria_id, fipe_ate_centavos);
create index faixas_categoria on public.faixas (categoria_id);
create table public.mensalidades (
  faixa_id uuid references public.faixas on delete cascade,
  plano_id text references public.planos,
  valor_centavos public.centavos not null,
  primary key (faixa_id, plano_id)
);
create index mensalidades_plano on public.mensalidades (plano_id);

-- As FKs compostas preservam o mesmo responsável em toda a negociação.
create table public.clientes (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null default auth.uid() references public.perfis,
  nome text not null check (btrim(nome) <> ''),
  celular text not null check (btrim(celular) <> ''),
  email text not null check (btrim(email) <> ''),
  criado_em timestamptz not null default now(),
  unique (id, vendedor_id)
);
create index clientes_vendedor on public.clientes (vendedor_id, nome);

create table public.veiculos (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null default auth.uid() references public.perfis,
  cliente_id uuid not null,
  placa text not null check (btrim(placa) <> ''),
  tipo public.tipo_veiculo not null,
  marca text not null check (btrim(marca) <> ''),
  modelo text not null check (btrim(modelo) <> ''),
  ano_modelo integer check (ano_modelo > 0),
  valor_fipe_centavos public.centavos not null,
  uf text check (uf ~ '^[A-Z]{2}$'),
  foreign key (cliente_id, vendedor_id) references public.clientes (id, vendedor_id),
  unique (id, cliente_id, vendedor_id)
);
create index veiculos_cliente on public.veiculos (cliente_id);
create index veiculos_vendedor on public.veiculos (vendedor_id, placa);

create table public.etapas_funil (
  id text primary key,
  nome text not null,
  ordem integer not null unique check (ordem >= 0),
  desfecho text check (desfecho in ('venda', 'perdida'))
);
create table public.negociacoes (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null default auth.uid() references public.perfis,
  cliente_id uuid not null,
  veiculo_id uuid not null,
  etapa_id text not null references public.etapas_funil,
  criada_em timestamptz not null default now(),
  foreign key (veiculo_id, cliente_id, vendedor_id)
    references public.veiculos (id, cliente_id, vendedor_id),
  unique (id, vendedor_id)
);
create index negociacoes_funil on public.negociacoes (vendedor_id, etapa_id, criada_em desc);
create index negociacoes_etapa on public.negociacoes (etapa_id);
create index negociacoes_veiculo on public.negociacoes (veiculo_id);
create index negociacoes_cliente on public.negociacoes (cliente_id);

-- O servidor confiável envia o resultado do motor. Metadados vêm das colunas.
create table public.cotacoes (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity (maxvalue 9007199254740991) unique,
  negociacao_id uuid not null,
  vendedor_id uuid not null references public.perfis,
  emitida_em timestamptz not null default clock_timestamp(),
  data date not null,
  valida_ate date generated always as (data + 7) stored,
  status public.status_cotacao not null,
  retrato jsonb not null,
  foreign key (negociacao_id, vendedor_id) references public.negociacoes (id, vendedor_id),
  unique (id, vendedor_id, status),
  check (jsonb_typeof(retrato) = 'object'),
  check ((
    retrato->>'status' = status::text
    and retrato->>'data' = to_char(data, 'YYYY-MM-DD')
    and retrato->>'valida_ate' = to_char(valida_ate, 'YYYY-MM-DD')
    and jsonb_typeof(retrato->'veiculo') = 'object'
    and jsonb_typeof(retrato->'veiculo'->'valor_fipe_centavos') = 'number'
    and retrato ?& array['base','regional','tabela','categoria','nome_regional','nome_tabela']
    and jsonb_typeof(retrato->'planos') = 'array'
    and case when status = 'ok' then
      jsonb_array_length(retrato->'planos') > 0
      and jsonb_array_length(retrato->'faixa') = 2
      and retrato ?& array['participacao','cobra_rastreador','adesao_original_centavos','adesao_final_centavos']
    else
      retrato->'planos' = '[]'::jsonb
      and retrato->>'motivo' in ('nao_coberto','ano_nao_coberto','sem_faixa','acima_do_teto')
      and retrato ?& array['teto_centavos','cobre_desde']
    end
  ) is true)
);
create index cotacoes_historico on public.cotacoes (negociacao_id, emitida_em desc);
create index cotacoes_vendedor on public.cotacoes (vendedor_id, emitida_em desc);
create index cotacoes_emissao on public.cotacoes (emitida_em desc);

create function cotacao_privado.completar_retrato() returns trigger
language plpgsql set search_path = '' as $$
declare
  valor jsonb;
begin
  -- JSONB não herda o domínio centavos. Verifica também os planos e seus adicionais.
  for valor in
    select item->'value' from jsonb_path_query(new.retrato,
      'strict $.** ? (@.type() == "object").keyvalue() ? (@.key like_regex "_centavos$")'
    ) as item where item->'value' <> 'null'::jsonb
    union all
    select jsonb_array_elements(new.retrato->'faixa')
  loop
    if jsonb_typeof(valor) <> 'number' or valor::numeric <> trunc(valor::numeric)
       or valor::numeric not between 0 and 9007199254740991 then
      raise exception 'O retrato exige valores inteiros em centavos.' using errcode = '23514';
    end if;
  end loop;

  new.retrato := new.retrato || jsonb_build_object(
    'numero', new.numero, 'cotado_por', new.vendedor_id, 'emitida_em', new.emitida_em
  );
  return new;
end;
$$;
create trigger completar_retrato before insert on public.cotacoes
  for each row execute function cotacao_privado.completar_retrato();

create function cotacao_privado.bloquear_mutacao() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Cotação emitida é imutável. Emita uma nova cotação.'
    using errcode = '55000';
end;
$$;
create trigger cotacoes_imutaveis before update or delete or truncate on public.cotacoes
  for each statement execute function cotacao_privado.bloquear_mutacao();

-- Um link por emissão com preço. Revogar o link não altera o retrato.
create table public.propostas (
  token uuid primary key default gen_random_uuid(),
  cotacao_id uuid not null unique,
  vendedor_id uuid not null,
  status public.status_cotacao not null default 'ok' check (status = 'ok'),
  criada_em timestamptz not null default now(),
  revogada_em timestamptz check (revogada_em >= criada_em),
  foreign key (cotacao_id, vendedor_id, status)
    references public.cotacoes (id, vendedor_id, status)
);
create index propostas_vendedor on public.propostas (vendedor_id);

-- Somente a identidade da sessão. A função do proprietário evita RLS recursiva em perfis.
create function cotacao_privado.papel_atual() returns public.papel_usuario
language sql stable security definer set search_path = '' as $$
  select papel from public.perfis where id = (select auth.uid()) and ativo
$$;
revoke all on all functions in schema cotacao_privado from public, anon, authenticated, service_role;
grant execute on function cotacao_privado.papel_atual() to authenticated;

-- Retira inclusive privilégios automáticos do Supabase, apenas nos objetos desta migration.
do $$
declare
  cadastro text[] := array[
    'regionais','regionais_ufs','bases','bases_regionais','categorias',
    'listas_de_veiculos','marcas_por_lista','servicos','adicionais','conflitos_adicionais',
    'planos','planos_regionais','planos_servicos','planos_adicionais',
    'tabelas','faixas','mensalidades','etapas_funil'
  ];
  comercial text[] := array['clientes','veiculos','negociacoes'];
  alvo text;
begin
  foreach alvo in array cadastro || comercial || array['perfis','cotacoes','propostas'] loop
    execute format('alter table public.%I enable row level security', alvo);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', alvo);
    execute format('grant select on public.%I to authenticated, service_role', alvo);

    if alvo = any(cadastro) then
      execute format('grant insert, update, delete on public.%I to authenticated', alvo);
      execute format('create policy leitura_ativa on public.%I for select to authenticated
        using ((select cotacao_privado.papel_atual()) is not null)', alvo);
    elsif alvo = any(comercial) then
      execute format('grant insert, update on public.%I to authenticated', alvo);
      execute format('create policy carteira on public.%I for all to authenticated
        using ((select cotacao_privado.papel_atual()) = ''vendedor'' and vendedor_id = (select auth.uid()))
        with check ((select cotacao_privado.papel_atual()) = ''vendedor'' and vendedor_id = (select auth.uid()))', alvo);
    elsif alvo = 'perfis' then
      execute 'grant insert, update on public.perfis to authenticated';
      execute 'create policy proprio_perfil on public.perfis for select to authenticated
        using (id = (select auth.uid()) and ativo)';
    else
      execute format('create policy historico on public.%I for select to authenticated
        using ((select cotacao_privado.papel_atual()) = ''administrador''
          or ((select cotacao_privado.papel_atual()) = ''vendedor'' and vendedor_id = (select auth.uid())))', alvo);
      continue;
    end if;

    execute format('create policy administracao on public.%I for all to authenticated
      using ((select cotacao_privado.papel_atual()) = ''administrador'')
      with check ((select cotacao_privado.papel_atual()) = ''administrador'')', alvo);
  end loop;
end;
$$;

revoke all on sequence public.cotacoes_numero_seq from public, anon, authenticated, service_role;
grant update (revogada_em) on public.propostas to service_role;

-- Única via de emissão da aplicação. O servidor autentica o vendedor e calcula
-- p_resultado com o motor TypeScript. Uma falha no segundo INSERT desfaz o primeiro.
create function public.emitir_cotacao(
  p_negociacao_id uuid,
  p_vendedor_id uuid,
  p_resultado jsonb
) returns table (cotacao_id uuid, numero bigint, token_proposta uuid)
language plpgsql security definer set search_path = '' as $$
declare
  dados_comerciais jsonb;
  situacao public.status_cotacao;
begin
  if (jsonb_typeof(p_resultado) = 'object'
      and p_resultado->>'status' in ('ok', 'fora_da_tabela')) is not true then
    raise exception 'Resultado não emissível.' using errcode = '22023';
  end if;
  situacao := (p_resultado->>'status')::public.status_cotacao;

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
          situacao, p_resultado || dados_comerciais)
  returning q.id, q.numero into cotacao_id, numero;

  if situacao = 'ok' then
    insert into public.propostas as pr (cotacao_id, vendedor_id)
    values (cotacao_id, p_vendedor_id)
    returning pr.token into token_proposta;
  end if;
  return next;
end;
$$;

revoke all on function public.emitir_cotacao(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.emitir_cotacao(uuid, uuid, jsonb) to service_role;

commit;
