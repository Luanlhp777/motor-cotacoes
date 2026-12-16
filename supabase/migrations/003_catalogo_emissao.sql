-- Revisar antes da aplicação. A consulta corresponde à de src/infra/catalogo/postgres.ts.
begin;

create function public.catalogo_cotacao() returns jsonb
language sql stable security invoker set search_path = '' as $catalogo$
  select dados.catalogo from (
with composicoes as (
  select pr.plano_id, pr.regional_id, jsonb_build_object(
    'servicos', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'servico', s.servico_id, 'detalhe', s.detalhe
      )) order by s.ordem)
      from public.planos_servicos s
      where (s.plano_id,s.regional_id) = (pr.plano_id,pr.regional_id)
    ), '[]'),
    'adicionais', coalesce((
      select jsonb_agg(jsonb_build_object(
        'adicional', a.adicional_id, 'preco_centavos', a.preco_centavos
      ) order by a.ordem)
      from public.planos_adicionais a
      where (a.plano_id,a.regional_id) = (pr.plano_id,pr.regional_id)
    ), '[]')
  ) as itens from public.planos_regionais pr
), marcas as (
  select m.lista_id, m.categoria_id,
    jsonb_agg(to_jsonb(m) - 'lista_id' - 'categoria_id' order by m.marca) as itens
  from public.marcas_por_lista m group by m.lista_id, m.categoria_id
), precos as (
  select f.tabela_id, f.categoria_id, f.fipe_de_centavos, jsonb_build_object(
    'categoria', f.categoria_id, 'fipe_de_centavos', f.fipe_de_centavos,
    'fipe_ate_centavos', f.fipe_ate_centavos, 'adesao_centavos', f.adesao_centavos,
    'cobra_rastreador', f.cobra_rastreador,
    'participacao', jsonb_strip_nulls(jsonb_build_object(
      'tipo', f.participacao_tipo, 'centavos', f.participacao_centavos, 'bps', f.participacao_bps
    )),
    'mensalidades', coalesce((
      select jsonb_object_agg(m.plano_id, m.valor_centavos)
      from public.mensalidades m where m.faixa_id = f.id
    ), '{}')
  ) as item from public.faixas f
), tetos as (
  select tabela_id, categoria_id, max(fipe_ate_centavos) as teto
  from public.faixas group by tabela_id, categoria_id
)
select jsonb_build_object(
  'regionais', array(
    select to_jsonb(r) || jsonb_build_object('ufs', array(
      select uf from public.regionais_ufs where regional_id = r.id order by uf
    )) from public.regionais r order by r.id
  ),
  'bases', array(
    select to_jsonb(b) || jsonb_build_object('regionais', array(
      select regional_id from public.bases_regionais where base_id = b.id order by regional_id
    )) from public.bases b order by b.id
  ),
  'categorias', array(select to_jsonb(c) from public.categorias c order by c.id),
  'listas_de_veiculos', coalesce((
    select jsonb_object_agg(l.id, coalesce((
      select jsonb_object_agg(m.categoria_id, m.itens) from marcas m where m.lista_id = l.id
    ), '{}')) from public.listas_de_veiculos l
  ), '{}'),
  'servicos', array(select jsonb_strip_nulls(to_jsonb(s)) from public.servicos s order by s.id),
  'adicionais', array(
    select to_jsonb(a) || jsonb_build_object('conflita_com', array(
      select conflita_com from public.conflitos_adicionais where adicional_id = a.id order by conflita_com
    )) from public.adicionais a order by a.id
  ),
  'planos', array(
    select jsonb_strip_nulls(to_jsonb(p)) || jsonb_build_object(
      'regionais', array(select regional_id from composicoes where plano_id = p.id order by regional_id),
      'composicao', coalesce((
        select jsonb_object_agg(regional_id, itens) from composicoes where plano_id = p.id
      ), '{}')
    ) from public.planos p order by p.ordem, p.id
  ),
  'tabelas', array(
    select (to_jsonb(t) - 'regional_id' - 'lista_id') || jsonb_build_object(
      'regional', t.regional_id, 'lista_de_veiculos', t.lista_id,
      'teto_centavos', coalesce((
        select jsonb_object_agg(categoria_id, teto) from tetos where tabela_id = t.id
      ), '{}'),
      'faixas', array(
        select item from precos where tabela_id = t.id order by categoria_id, fipe_de_centavos
      )
    ) from public.tabelas t order by t.id
  )
) as catalogo
  ) dados
  where (select cotacao_privado.papel_atual()) is not null;
$catalogo$;

revoke all on function public.catalogo_cotacao() from public, anon, authenticated, service_role;
grant execute on function public.catalogo_cotacao() to authenticated;

-- A RPC da 001 já bloqueia negociação, cliente e perfil. A leitura com FOR SHARE
-- aguarda eventual edição do veículo e impede nova alteração até o fim da emissão.
create function cotacao_privado.conferir_veiculo() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  atual jsonb;
  origem jsonb;
begin
  select jsonb_build_object(
    'placa', v.placa, 'tipo', v.tipo, 'marca', v.marca, 'modelo', v.modelo,
    'ano_modelo', v.ano_modelo, 'valor_fipe_centavos', v.valor_fipe_centavos, 'uf', v.uf
  ), jsonb_build_object(
    'veiculo_id', v.id, 'cliente_id', v.cliente_id, 'cliente', new.retrato->'cliente'->>'nome',
    'vendedor', new.retrato->'vendedor'->>'nome', 'whatsapp', new.retrato->'vendedor'->>'whatsapp',
    'base', b.nome
  ) into atual, origem
  from public.negociacoes n
  join public.veiculos v on (v.id,v.cliente_id,v.vendedor_id) = (n.veiculo_id,n.cliente_id,n.vendedor_id)
  join public.bases b on b.id = new.retrato->>'base'
  where n.id = new.negociacao_id and n.vendedor_id = new.vendedor_id
  for share of v, b;

  if not found or jsonb_strip_nulls(atual) is distinct from jsonb_strip_nulls(new.retrato->'veiculo')
     or (new.retrato ? '_origem' and origem is distinct from new.retrato->'_origem') then
    raise exception 'Dados da negociação alterados. Recalcule a cotação.' using errcode = 'P3001';
  end if;
  new.retrato := (new.retrato - '_origem') || jsonb_build_object('nome_base', origem->>'base');
  return new;
end;
$$;
revoke all on function cotacao_privado.conferir_veiculo() from public, anon, authenticated, service_role;
create trigger conferir_veiculo before insert on public.cotacoes
  for each row execute function cotacao_privado.conferir_veiculo();

-- Solicitações repetidas da mesma prévia não consomem uma segunda proposta.
create unique index cotacoes_por_pedido on public.cotacoes
  (negociacao_id, (retrato->>'pedido')) where retrato ? 'pedido';

commit;
