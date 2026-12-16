-- Aplicar somente após retirar todos os emissores anteriores à 007.
begin;
set local lock_timeout = '2s';
do $$
begin
  update cotacao_privado.versao_catalogo set obrigatoria = true where id = 1;
  if not found then
    raise exception 'Controle do catálogo indisponível' using errcode = 'P3003';
  end if;
end;
$$;
commit;
