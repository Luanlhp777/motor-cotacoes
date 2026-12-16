-- Executar com visibilidade de todo o catálogo e do histórico. Apenas totais.
-- A política RLS da sessão limita os registros contados. Contagens podem se sobrepor.
begin transaction isolation level repeatable read read only;

with datas as (
  select q.data, q.valida_ate, (q.emitida_em at time zone 'America/Sao_Paulo')::date as emissao,
    (current_timestamp at time zone 'America/Sao_Paulo')::date as hoje,
    q.retrato->>'data' as data_retrato, q.retrato->>'valida_ate' as validade_retrato,
    p.cotacao_id is not null and p.revogada_em is null as link_nao_revogado
  from public.cotacoes q left join public.propostas p on p.cotacao_id = q.id
), revisao as (
  select *, (data < date '0001-01-01' or not isfinite(emissao) or data > emissao or data > hoje
    or valida_ate <> data + 7 or data_retrato is distinct from to_char(data,'YYYY-MM-DD')
    or validade_retrato is distinct from to_char(valida_ate,'YYYY-MM-DD')) as inconsistente
  from datas
)
select count(*) as cotacoes,
  count(*) filter (where data > hoje) as futuras_hoje,
  count(*) filter (where data > emissao) as futuras_na_emissao,
  count(*) filter (where inconsistente) as datas_inconsistentes,
  count(*) filter (where link_nao_revogado and inconsistente) as propostas_inconsistentes,
  count(*) filter (where link_nao_revogado and valida_ate < hoje) as expiradas_sem_revogacao
from revisao;

select c.tipo_veiculo as tipo_categoria, p.tipo_veiculo as tipo_plano,
  count(*) as mensalidades_incompativeis, count(distinct f.id) as faixas_afetadas
from public.mensalidades m
join public.faixas f on f.id = m.faixa_id
join public.categorias c on c.id = f.categoria_id
join public.planos p on p.id = m.plano_id
where p.tipo_veiculo <> c.tipo_veiculo
group by c.tipo_veiculo, p.tipo_veiculo;

-- Grupos sem resultados compatíveis segundo R12/R13, inclusive sem mensalidade.
select count(*) as faixas_sem_plano_disponivel
from public.faixas f
join public.tabelas t on t.id = f.tabela_id
join public.categorias c on c.id = f.categoria_id
where not exists (
  select 1 from public.mensalidades m
  join public.planos p on p.id = m.plano_id
  join public.planos_regionais r on r.plano_id = p.id
  where m.faixa_id = f.id and r.regional_id = t.regional_id and p.tipo_veiculo = c.tipo_veiculo
);

commit;
