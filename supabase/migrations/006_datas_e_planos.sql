-- KF-011 / KF-013. Não reescrever o histórico nem validar retroativamente o legado.
begin;

-- A 001 já gera valida_ate = data + 7 e confere as datas do retrato.
alter table public.cotacoes add constraint cotacoes_data_comercial check (
  data >= date '0001-01-01' and isfinite(emitida_em)
  and data <= (emitida_em at time zone 'America/Sao_Paulo')::date
) not valid;

-- O dia corrente é uma condição de admissão, inclusive para cotações sem preço.
create function cotacao_privado.conferir_data_cotacao() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.data > (clock_timestamp() at time zone 'America/Sao_Paulo')::date then
    raise exception 'A data da cotação não pode ser futura.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function cotacao_privado.conferir_data_cotacao()
  from public, anon, authenticated, service_role;
create trigger conferir_data_cotacao before insert on public.cotacoes
  for each row execute function cotacao_privado.conferir_data_cotacao();

-- A FK garante a existência. Bloquear os tipos consultados durante a gravação.
create function cotacao_privado.conferir_tipos_comerciais() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  faixa uuid;
  plano text;
  categoria text;
  item record;
begin
  case tg_table_name
    when 'mensalidades' then faixa := new.faixa_id; plano := new.plano_id;
    when 'faixas' then faixa := new.id;
    when 'planos' then plano := new.id;
    when 'categorias' then categoria := new.id;
  end case;

  for item in
    select c.tipo_veiculo as tipo_categoria, p.tipo_veiculo as tipo_plano
    from public.faixas f
    join public.categorias c on c.id = f.categoria_id
    join public.mensalidades m on m.faixa_id = f.id
    join public.planos p on p.id = m.plano_id
    where (faixa is null or f.id = faixa)
      and (plano is null or p.id = plano)
      and (categoria is null or c.id = categoria)
    for share of f,c,p
  loop
    if item.tipo_categoria <> item.tipo_plano then
      raise exception 'Plano incompatível com a categoria da faixa' using errcode = 'P3002';
    end if;
  end loop;
  return new;
end;
$$;

revoke all on function cotacao_privado.conferir_tipos_comerciais()
  from public, anon, authenticated, service_role;

create trigger conferir_tipo_mensalidade after insert or update on public.mensalidades
  for each row execute function cotacao_privado.conferir_tipos_comerciais();
create trigger conferir_tipo_plano after update of tipo_veiculo on public.planos
  for each row when (old.tipo_veiculo is distinct from new.tipo_veiculo)
  execute function cotacao_privado.conferir_tipos_comerciais();
create trigger conferir_tipo_categoria after update of tipo_veiculo on public.categorias
  for each row when (old.tipo_veiculo is distinct from new.tipo_veiculo)
  execute function cotacao_privado.conferir_tipos_comerciais();

-- A RPC da 004 atualiza a categoria antes de substituir as mensalidades.
-- Conferir o estado final da faixa, inclusive em alterações diretas.
create constraint trigger conferir_tipo_faixa after update of categoria_id on public.faixas
  deferrable initially deferred
  for each row when (old.categoria_id is distinct from new.categoria_id)
  execute function cotacao_privado.conferir_tipos_comerciais();

-- Conferir apenas a nova emissão. Propostas antigas usam sempre o retrato congelado.
create function cotacao_privado.conferir_planos_emitidos() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  tipo public.tipo_veiculo;
  item jsonb;
begin
  select c.tipo_veiculo into tipo from public.categorias c
    where c.id = new.retrato->>'categoria' for share;
  if not found or tipo::text is distinct from new.retrato->'veiculo'->>'tipo' then
    raise exception 'Categoria incompatível com o veículo' using errcode = 'P3002';
  end if;
  for item in select jsonb_array_elements(new.retrato->'planos') loop
    perform 1 from public.planos p
      where p.id = item->>'plano' and p.tipo_veiculo = tipo for share;
    if not found then
      raise exception 'Plano incompatível com o veículo' using errcode = 'P3002';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function cotacao_privado.conferir_planos_emitidos()
  from public, anon, authenticated, service_role;
create trigger validar_planos_emitidos before insert on public.cotacoes
  for each row when (new.status = 'ok')
  execute function cotacao_privado.conferir_planos_emitidos();

commit;
