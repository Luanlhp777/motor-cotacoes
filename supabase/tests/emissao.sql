-- Executar somente em banco local descartável após a migration, como proprietário.
-- Erros inesperados interrompem a suíte. Todos os registros são fictícios.
begin;

insert into auth.users (id) values
  ('10000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002');
insert into public.bases (id,nome,publico) values ('teste','Teste','interno');
insert into public.categorias values ('c','Categoria teste','carro',9999);
insert into public.planos values ('p','Plano teste',null,'carro',1);
insert into public.perfis (id,nome,base_id,whatsapp) values
  ('10000000-0000-4000-8000-000000000001','Vendedor A','teste','+5511999990001'),
  ('10000000-0000-4000-8000-000000000002','Vendedor B','teste','+5511999990002');
insert into public.clientes (id,vendedor_id,nome,celular,email) values
  ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',
   'Cliente A','11999999999','privado@example.test');
insert into public.veiculos (id,vendedor_id,cliente_id,placa,tipo,marca,modelo,valor_fipe_centavos,ano_modelo,uf)
values ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',
        '20000000-0000-4000-8000-000000000001','ABC1234','carro','Marca','Modelo',100,2020,'SP');
insert into public.etapas_funil (id,nome,ordem) values ('novo_lead','Teste',99) on conflict (id) do nothing;
insert into public.negociacoes (id,vendedor_id,cliente_id,veiculo_id,etapa_id)
values ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',
        '20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','novo_lead');

do $$
declare
  valor text;
  assinatura regprocedure := 'public.emitir_cotacao(uuid,uuid,jsonb)'::regprocedure;
begin
  foreach valor in array array[null, '', '+012345678', '11999999999', '+55 11 99999-0001',
                               '+1234567', '+1234567890123456', '+55119999abcde'] loop
    begin
      update public.perfis set whatsapp = valor where base_id = 'teste';
      raise exception 'WhatsApp inválido aceito: %', valor;
    exception when check_violation then null;
    end;
  end loop;
  if has_function_privilege('anon', assinatura, 'execute')
     or has_function_privilege('authenticated', assinatura, 'execute')
     or not has_function_privilege('service_role', assinatura, 'execute')
     or has_any_column_privilege('service_role','public.cotacoes','insert')
     or has_any_column_privilege('service_role','public.propostas','insert')
     or has_table_privilege('service_role','cotacao_privado.importacoes','insert') then
    raise exception 'Permissões de emissão ou importação incorretas';
  end if;
end;
$$;

set local role anon;
do $$
begin
  perform public.emitir_cotacao(null,null,null);
  raise exception 'anon conseguiu emitir';
exception when insufficient_privilege then null;
end;
$$;
reset role;
set local role authenticated;
do $$
begin
  perform public.emitir_cotacao(null,null,null);
  raise exception 'authenticated conseguiu emitir';
exception when insufficient_privilege then null;
end;
$$;
reset role;

-- A falha ocorre no segundo INSERT, depois de a cotação ter recebido um número.
create function pg_temp.falhar_link() returns trigger language plpgsql as $$
begin
  raise exception 'Falha simulada ao criar proposta' using errcode = 'P9001';
end;
$$;
create trigger falhar_link before insert on public.propostas
  for each row execute function pg_temp.falhar_link();

select set_config('teste.versao',versao::text,true) from cotacao_privado.versao_catalogo;
set local role service_role;
do $$
declare
  negocio uuid := '40000000-0000-4000-8000-000000000001';
  vendedor uuid := '10000000-0000-4000-8000-000000000001';
  resultado jsonb := '{
    "data":"2026-01-01","valida_ate":"2026-01-08","base":"teste","status":"ok",
    "veiculo":{"placa":"ABC1234","tipo":"carro","marca":"Marca","modelo":"Modelo","valor_fipe_centavos":100,"ano_modelo":2020,"uf":"SP"},
    "regional":"r","nome_regional":"R","tabela":"t","nome_tabela":"T","categoria":"c",
    "faixa":[0,100],"participacao":{"tipo":"fixa","bps":null,"valor_centavos":10},
    "cobra_rastreador":false,"adesao_original_centavos":0,"adesao_final_centavos":0,
    "planos":[{"plano":"p","mensalidade_original_centavos":50}],
    "cliente":{"nome":"Falso","email":"privado@example.test"},"vendedor":{"nome":"Falso"}
  }';
  emissao record;
begin
  resultado := resultado || jsonb_build_object('_versao_catalogo',current_setting('teste.versao'));
  perform set_config('teste.resultado',resultado::text,true);
  begin
    perform public.emitir_cotacao(negocio,vendedor,resultado);
    raise exception 'A criação do link deveria falhar';
  exception when sqlstate 'P9001' then null;
  end;
  if exists (select from public.cotacoes where negociacao_id = negocio)
     or exists (select from public.propostas where vendedor_id = vendedor) then
    raise exception 'Emissão parcial após falha';
  end if;
  begin
    perform public.emitir_cotacao(negocio,vendedor,'{"status":"erro"}');
    raise exception 'Emissão de erro aceita';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.emitir_cotacao(negocio,'10000000-0000-4000-8000-000000000002',resultado);
    raise exception 'Outro vendedor emitiu';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.emitir_cotacao(negocio,vendedor,resultado || '{"base":"outra"}');
    raise exception 'Outra base aceita';
  exception when insufficient_privilege then null;
  end;

  -- O gatilho ainda falharia se a emissão sem preço tentasse criar um link.
  select * into strict emissao from public.emitir_cotacao(negocio,vendedor,
    (resultado - array['faixa','participacao','cobra_rastreador','adesao_original_centavos',
                       'adesao_final_centavos']) ||
    '{"status":"fora_da_tabela","planos":[],"motivo":"sem_faixa","teto_centavos":null,"cobre_desde":null}');
  if emissao.token_proposta is not null or not exists (
    select from public.cotacoes where id = emissao.cotacao_id and status = 'fora_da_tabela'
  ) then raise exception 'Emissão fora da tabela incorreta'; end if;
end;
$$;
reset role;
drop trigger falhar_link on public.propostas;

set local role service_role;
do $$
declare
  emissao record;
begin
  select * into strict emissao from public.emitir_cotacao(
    '40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',
    current_setting('teste.resultado')::jsonb);
  if not exists (
    select from public.cotacoes q join public.propostas p on q.id = p.cotacao_id
    where q.id = emissao.cotacao_id and q.numero = emissao.numero
      and p.token = emissao.token_proposta and q.status = 'ok'
  ) then raise exception 'Link ausente ou divergente'; end if;
end;
$$;
reset role;
update public.clientes set nome = 'Novo nome' where id = '20000000-0000-4000-8000-000000000001';
update public.perfis set nome = 'Outro', whatsapp = '+5511999990003', ativo = false
where id = '10000000-0000-4000-8000-000000000001';
set local role service_role;
do $$
begin
  begin
    perform public.emitir_cotacao('40000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000001',current_setting('teste.resultado')::jsonb);
    raise exception 'Perfil inativo emitiu';
  exception when insufficient_privilege then null;
  end;
  if (select count(*) from public.cotacoes
      where negociacao_id = '40000000-0000-4000-8000-000000000001'
        and retrato->'cliente' = '{"nome":"Cliente A"}'::jsonb
        and retrato->'vendedor' = '{"nome":"Vendedor A","whatsapp":"+5511999990001"}'::jsonb
        and retrato::text not like '%privado@example.test%'
        and retrato::text not like '%11999999999%') <> 2 then
    raise exception 'Retrato comercial incorreto';
  end if;
end;
$$;
reset role;
rollback;
