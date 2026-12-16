-- KF-007 e KF-008. A 001 já gera UUID, responsável (auth.uid()) e datas.
begin;

revoke insert, update on public.clientes, public.veiculos, public.negociacoes
  from public, anon, authenticated, service_role;

grant insert (nome, celular, email), update (nome, celular, email)
  on public.clientes to authenticated;
grant insert (cliente_id, placa, tipo, marca, modelo, ano_modelo, valor_fipe_centavos, uf),
  update (placa, tipo, marca, modelo, ano_modelo, valor_fipe_centavos, uf)
  on public.veiculos to authenticated;
grant insert (cliente_id, veiculo_id), update (etapa_id)
  on public.negociacoes to authenticated;

alter table public.negociacoes alter column etapa_id set default 'novo_lead';

-- Mesmo uma carga privilegiada começa em novo_lead. A FK garante a existência
-- da etapa e o gatilho impede destinos fora do funil aceito por moverEtapa.
create function cotacao_privado.validar_etapa_comercial() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.etapa_id <> 'novo_lead' then
    raise exception 'Etapa inicial inválida' using errcode = '23514';
  end if;
  if new.etapa_id not in ('novo_lead','cotacao','em_negociacao','venda','perdida') then
    raise exception 'Etapa fora do funil comercial' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function cotacao_privado.validar_etapa_comercial()
  from public, anon, authenticated, service_role;
create trigger validar_etapa_comercial after insert or update of etapa_id on public.negociacoes
  for each row execute function cotacao_privado.validar_etapa_comercial();

-- As políticas restritivas complementam as permissivas da 001.
-- Administradores mantêm a leitura e edição permitidas, sem criar carteira própria.
create policy criacao_vendedor on public.clientes as restrictive for insert to authenticated
  with check ((select cotacao_privado.papel_atual()) = 'vendedor');
create policy criacao_vendedor on public.veiculos as restrictive for insert to authenticated
  with check ((select cotacao_privado.papel_atual()) = 'vendedor');
create policy criacao_vendedor on public.negociacoes as restrictive for insert to authenticated
  with check ((select cotacao_privado.papel_atual()) = 'vendedor' and etapa_id = 'novo_lead');

-- NOT VALID preserva o legado e exige conformidade em cada INSERT ou UPDATE.
-- A 001 já restringe tipo, centavos, titularidade e vínculos por enum, domínio e FKs.
alter table public.clientes
  add constraint clientes_nome_comercial check (
    char_length(nome) between 2 and 150 and nome ~ '[[:alpha:]]' and nome !~ '^[[:space:]]|[[:space:]]$|[[:space:]]{2}|[[:cntrl:]]'
  ) not valid,
  add constraint clientes_celular_comercial check (
    celular ~ '^[1-9][0-9]9[0-9]{8}$'
  ) not valid,
  add constraint clientes_email_comercial check (
    char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
  ) not valid;

alter table public.veiculos
  add constraint veiculos_placa_comercial check (
    placa ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'
  ) not valid,
  add constraint veiculos_marca_comercial check (
    char_length(marca) between 1 and 100 and marca ~ '[[:alnum:]]' and marca !~ '^[[:space:]]|[[:space:]]$'
  ) not valid,
  add constraint veiculos_modelo_comercial check (
    char_length(modelo) between 1 and 200 and modelo ~ '[[:alnum:]]' and modelo !~ '^[[:space:]]|[[:space:]]$'
  ) not valid,
  add constraint veiculos_ano_comercial check (
    ano_modelo is not null and ano_modelo between 1886 and extract(year from current_date) + 1
  ) not valid,
  add constraint veiculos_uf_comercial check (
    uf is not null and uf in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS',
      'MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')
  ) not valid;

-- Mantém a assinatura e SECURITY INVOKER. Omitir as colunas geradas é obrigatório.
create or replace function public.criar_negociacao(
  p_cliente_id uuid,
  p_veiculo_id uuid,
  p_cliente jsonb,
  p_veiculo jsonb
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  vendedor uuid := auth.uid();
  cliente uuid := p_cliente_id;
  veiculo uuid := p_veiculo_id;
  negocio uuid;
begin
  if not exists (
    select 1 from public.perfis p join public.bases b on b.id = p.base_id
    where p.id = vendedor and p.ativo and p.papel = 'vendedor'
  ) then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;

  if (cliente is null) = (p_cliente is null)
     or (veiculo is null) = (p_veiculo is null)
     or (cliente is null and veiculo is not null) then
    raise exception 'Seleção inválida' using errcode = '22023';
  end if;

  if cliente is null then
    if (jsonb_typeof(p_cliente) = 'object'
        and jsonb_typeof(p_cliente->'nome') = 'string'
        and jsonb_typeof(p_cliente->'celular') = 'string'
        and jsonb_typeof(p_cliente->'email') = 'string'
        and length(btrim(p_cliente->>'nome')) between 2 and 150
        and p_cliente->>'celular' ~ '^[1-9][0-9]9[0-9]{8}$'
        and length(p_cliente->>'email') <= 254
        and p_cliente->>'email' ~ '^[^ @]+@[^ @]+[.][^ @]+$') is not true then
      raise exception 'Cliente inválido' using errcode = '22023';
    end if;
    insert into public.clientes (nome, celular, email)
    values (btrim(p_cliente->>'nome'), p_cliente->>'celular', p_cliente->>'email')
    returning id into cliente;
  elsif not exists (select 1 from public.clientes where id = cliente and vendedor_id = vendedor) then
    raise exception 'Cliente indisponível' using errcode = '42501';
  end if;

  if veiculo is null then
    if (jsonb_typeof(p_veiculo) = 'object'
        and jsonb_typeof(p_veiculo->'marca') = 'string'
        and jsonb_typeof(p_veiculo->'modelo') = 'string'
        and p_veiculo->>'placa' ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'
        and length(btrim(p_veiculo->>'marca')) between 1 and 100
        and length(btrim(p_veiculo->>'modelo')) between 1 and 200
        and p_veiculo->>'ano_modelo' ~ '^[0-9]{4}$'
        and (p_veiculo->>'ano_modelo')::integer between 1886 and extract(year from current_date) + 1
        and jsonb_typeof(p_veiculo->'valor_fipe_centavos') = 'number'
        and p_veiculo->>'valor_fipe_centavos' ~ '^[0-9]+$'
        and p_veiculo->>'uf' in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS',
          'MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')) is not true then
      raise exception 'Veículo inválido' using errcode = '22023';
    end if;
    insert into public.veiculos
      (cliente_id, placa, tipo, marca, modelo, ano_modelo, valor_fipe_centavos, uf)
    values (cliente, p_veiculo->>'placa', (p_veiculo->>'tipo')::public.tipo_veiculo,
      btrim(p_veiculo->>'marca'), btrim(p_veiculo->>'modelo'), (p_veiculo->>'ano_modelo')::integer,
      (p_veiculo->>'valor_fipe_centavos')::bigint, p_veiculo->>'uf')
    returning id into veiculo;
  elsif not exists (
    select 1 from public.veiculos
    where id = veiculo and cliente_id = cliente and vendedor_id = vendedor
  ) then
    raise exception 'Veículo indisponível' using errcode = '42501';
  end if;

  insert into public.negociacoes (cliente_id, veiculo_id)
  values (cliente, veiculo) returning id into negocio;
  return negocio;
end;
$$;

revoke all on function public.criar_negociacao(uuid, uuid, jsonb, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.criar_negociacao(uuid, uuid, jsonb, jsonb) to authenticated;

commit;
