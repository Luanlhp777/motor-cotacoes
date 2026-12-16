-- Somente em reversão autorizada, ANTES de voltar a publicar 8ada5be.
-- Aceita a ausência do campo. Versões presentes continuam obrigatoriamente válidas.
begin;
set local lock_timeout = '2s';
do $$
begin
  update cotacao_privado.versao_catalogo set obrigatoria = false where id = 1;
  if not found then raise exception 'Controle do catálogo indisponível' using errcode = 'P3003'; end if;
end;
$$;
commit;
