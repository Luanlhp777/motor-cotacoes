-- Aplicação posterior à revisão. Uma chamada RPC é uma única transação.
begin;

create function public.criar_negociacao(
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
        and length(btrim(p_cliente->>'nome')) between 2 and 150
        and p_cliente->>'celular' ~ '^[1-9][0-9]9[0-9]{8}$'
        and length(p_cliente->>'email') <= 254
        and p_cliente->>'email' ~ '^[^ @]+@[^ @]+[.][^ @]+$') is not true then
      raise exception 'Cliente inválido' using errcode = '22023';
    end if;
    insert into public.clientes (vendedor_id, nome, celular, email)
    values (vendedor, btrim(p_cliente->>'nome'), p_cliente->>'celular', p_cliente->>'email')
    returning id into cliente;
  elsif not exists (select 1 from public.clientes where id = cliente and vendedor_id = vendedor) then
    raise exception 'Cliente indisponível' using errcode = '42501';
  end if;

  if veiculo is null then
    if (jsonb_typeof(p_veiculo) = 'object'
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
      (vendedor_id, cliente_id, placa, tipo, marca, modelo, ano_modelo, valor_fipe_centavos, uf)
    values (vendedor, cliente, p_veiculo->>'placa', (p_veiculo->>'tipo')::public.tipo_veiculo,
      btrim(p_veiculo->>'marca'), btrim(p_veiculo->>'modelo'), (p_veiculo->>'ano_modelo')::integer,
      (p_veiculo->>'valor_fipe_centavos')::bigint, p_veiculo->>'uf')
    returning id into veiculo;
  elsif not exists (
    select 1 from public.veiculos
    where id = veiculo and cliente_id = cliente and vendedor_id = vendedor
  ) then
    raise exception 'Veículo indisponível' using errcode = '42501';
  end if;

  insert into public.negociacoes (vendedor_id, cliente_id, veiculo_id, etapa_id)
  values (vendedor, cliente, veiculo, 'novo_lead') returning id into negocio;
  return negocio;
end;
$$;

revoke all on function public.criar_negociacao(uuid, uuid, jsonb, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.criar_negociacao(uuid, uuid, jsonb, jsonb) to authenticated;

commit;
