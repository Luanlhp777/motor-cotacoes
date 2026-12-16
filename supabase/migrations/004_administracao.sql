begin;

-- Também protege edições diretas pela Data API. A identidade do perfil é permanente.
create function cotacao_privado.proteger_administrador() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.id <> old.id then
    raise exception 'Identidade imutável' using errcode = '42501';
  end if;
  if old.ativo and old.papel = 'administrador'
     and (not new.ativo or new.papel <> 'administrador') then
    if old.id = auth.uid() then
      raise exception 'Preserve o próprio acesso' using errcode = '42501';
    end if;
    -- Mantém pelo menos um outro administrador ativo até o commit.
    perform id from public.perfis where ativo and papel = 'administrador' and id <> old.id
      order by id limit 1 for update;
    if not found then
      raise exception 'Último administrador' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function cotacao_privado.proteger_administrador() from public, anon, authenticated, service_role;
create trigger proteger_administrador before update on public.perfis
  for each row execute function cotacao_privado.proteger_administrador();

-- Uma operação por chamada. As políticas da 001 continuam em vigor.
create function public.salvar_configuracao(p_modulo text, p_dados jsonb) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  chave text := nullif(p_dados->>'id','');
  titulo text := btrim(p_dados->>'nome');
  regiao text := p_dados->>'regional_id';
  tabela public.tabelas;
  faixa public.faixas;
begin
  if cotacao_privado.papel_atual() is distinct from 'administrador' then
    raise exception 'Acesso restrito' using errcode = '42501';
  end if;
  if p_modulo not in ('composicao','faixas') and coalesce(titulo,'') = '' then
    raise exception 'Nome obrigatório' using errcode = '22023';
  end if;
  case p_modulo
    when 'regionais' then
      update public.regionais set nome = titulo where id = chave;
      if not found then raise no_data_found; end if;
      if jsonb_typeof(p_dados->'ufs') is distinct from 'array' then raise invalid_parameter_value; end if;
      if exists (
        select 1 from jsonb_array_elements_text(p_dados->'ufs')
        where value is null or value not in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS',
          'MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')
      ) then raise invalid_parameter_value; end if;
      delete from public.regionais_ufs where regional_id = chave and not (p_dados->'ufs' ? uf);
      insert into public.regionais_ufs(uf, regional_id)
        select value, chave from jsonb_array_elements_text(p_dados->'ufs') order by value
        on conflict (uf) do update set regional_id = excluded.regional_id;
    when 'bases' then
      update public.bases set nome = titulo, publico = p_dados->>'publico' where id = chave;
      if not found then raise no_data_found; end if;
      if jsonb_typeof(p_dados->'regionais') is distinct from 'array' then raise invalid_parameter_value; end if;
      delete from public.bases_regionais where base_id = chave;
      insert into public.bases_regionais(base_id, regional_id)
        select chave, value from jsonb_array_elements_text(p_dados->'regionais');
    when 'servicos' then
      if coalesce(btrim(p_dados->>'tipo'),'') = '' then raise invalid_parameter_value; end if;
      if chave is null then
        chave := gen_random_uuid()::text;
        insert into public.servicos(id,nome,tipo,descricao)
          values(chave,titulo,p_dados->>'tipo',p_dados->>'descricao');
      else
        update public.servicos set nome = titulo, tipo = p_dados->>'tipo',
          descricao = p_dados->>'descricao' where id = chave;
        if not found then raise no_data_found; end if;
      end if;
    when 'adicionais' then
      if chave is null then
        chave := gen_random_uuid()::text;
        insert into public.adicionais(id,nome,preco_centavos)
          values(chave,titulo,(p_dados->>'preco_centavos')::bigint);
      else
        update public.adicionais set nome = titulo,
          preco_centavos = (p_dados->>'preco_centavos')::bigint where id = chave;
        if not found then raise no_data_found; end if;
      end if;
    when 'planos' then
      update public.planos set nome = titulo, descricao = p_dados->>'descricao',
        tipo_veiculo = (p_dados->>'tipo_veiculo')::public.tipo_veiculo,
        ordem = (p_dados->>'ordem')::integer where id = chave;
      if not found then raise no_data_found; end if;
    when 'composicao' then
      perform id from public.planos where id = chave for update;
      if not found then raise no_data_found; end if;
      perform id from public.regionais where id = regiao;
      if not found then raise no_data_found; end if;
      if jsonb_typeof(p_dados->'atende') is distinct from 'boolean'
        or jsonb_typeof(p_dados->'servicos') is distinct from 'array'
        or jsonb_typeof(p_dados->'adicionais') is distinct from 'array' then
        raise invalid_parameter_value;
      end if;
      -- A FK em cascata remove somente os filhos deste par.
      delete from public.planos_regionais where plano_id = chave and regional_id = regiao;
      if (p_dados->>'atende')::boolean then
        insert into public.planos_regionais values (chave,regiao);
        insert into public.planos_servicos(plano_id,regional_id,servico_id,ordem,detalhe)
          select chave,regiao,s.servico_id,s.ordem,s.detalhe
          from jsonb_to_recordset(p_dados->'servicos') as s(servico_id text, ordem integer, detalhe text);
        insert into public.planos_adicionais(plano_id,regional_id,adicional_id,ordem,preco_centavos)
          select chave,regiao,a.adicional_id,a.ordem,a.preco_centavos
          from jsonb_to_recordset(p_dados->'adicionais') as a(adicional_id text, ordem integer, preco_centavos bigint);
      end if;
    when 'tabelas' then
      tabela := jsonb_populate_record(null::public.tabelas,p_dados);
      if chave is null then
        chave := gen_random_uuid()::text;
        tabela.id := chave;
        insert into public.tabelas select tabela.*;
      else
        update public.tabelas set nome = titulo, vigente_de = tabela.vigente_de,
          vigente_ate = tabela.vigente_ate, adesao_padrao_centavos = tabela.adesao_padrao_centavos
          where id = chave;
        if not found then raise no_data_found; end if;
      end if;
    when 'faixas' then
      if jsonb_typeof(p_dados->'mensalidades') is distinct from 'array' then raise invalid_parameter_value; end if;
      if jsonb_array_length(p_dados->'mensalidades') = 0 then raise invalid_parameter_value; end if;
      faixa := jsonb_populate_record(null::public.faixas,p_dados);
      if chave is null then
        faixa.id := gen_random_uuid();
        chave := faixa.id::text;
        insert into public.faixas select faixa.*;
      else
        update public.faixas set categoria_id = faixa.categoria_id,
          fipe_de_centavos = faixa.fipe_de_centavos, fipe_ate_centavos = faixa.fipe_ate_centavos,
          adesao_centavos = faixa.adesao_centavos, participacao_tipo = faixa.participacao_tipo,
          participacao_centavos = faixa.participacao_centavos, participacao_bps = faixa.participacao_bps,
          cobra_rastreador = faixa.cobra_rastreador
          where id = faixa.id and tabela_id = faixa.tabela_id;
        if not found then raise no_data_found; end if;
      end if;
      delete from public.mensalidades where faixa_id = faixa.id;
      insert into public.mensalidades(faixa_id,plano_id,valor_centavos)
        select faixa.id,m.plano_id,m.valor_centavos
        from jsonb_to_recordset(p_dados->'mensalidades') as m(plano_id text, valor_centavos bigint);
    else raise invalid_parameter_value;
  end case;
  return chave;
end;
$$;
revoke all on function public.salvar_configuracao(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.salvar_configuracao(text,jsonb) to authenticated;
commit;
