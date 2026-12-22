-- ============================================================================
-- PACOTE 4 — BACKFILL TERRITORIAL (associacao estabelecimento <-> bairro)
-- ----------------------------------------------------------------------------
-- ARQUIVO PREPARADO PARA REVISAO E AUTORIZACAO.
-- NAO deve ser executado automaticamente. Uso manual, sob autorizacao expressa.
-- Nesta etapa (PACOTE 4) este script foi apenas PREPARADO e NAO foi executado.
--
-- O QUE FAZ
--   Cria associacoes em public.business_neighborhoods entre os estabelecimentos
--   existentes e o bairro correspondente, a partir do texto LEGADO
--   (businesses.neighborhood + businesses.city), SOMENTE quando a
--   correspondencia e SEGURA (exata ou normalizada unica). Casos ambiguos e
--   sem correspondencia NAO sao associados.
--
-- GARANTIAS
--   * Idempotente: NOT EXISTS + ON CONFLICT DO NOTHING. Reaplicar = no-op.
--   * NAO altera public.businesses nem qualquer outra tabela existente.
--   * NAO cria municipios nem bairros (nenhum INSERT em municipalities/neighborhoods).
--   * NAO toca em dados financeiros, avaliacoes, favoritos, eventos, estatisticas.
--   * NUNCA associa negocio cujo texto legado case com MAIS DE UM bairro
--     (ambiguidade) nem quando nao ha correspondencia: esses registros sao
--     EXCLUIDOS do INSERT e apenas REPORTADOS nos SELECTs de conferencia.
--   * Preserva associacoes ja existentes: negocios que JA possuem qualquer
--     vinculo em business_neighborhoods NAO sao tocados (o backfill so adiciona
--     para quem hoje esta SEM associacao).
--   * No maximo UM bairro principal por negocio: o backfill insere, no maximo,
--     UMA linha por negocio, marcada como principal, respeitando o indice unico
--     parcial business_neighborhoods_primary_uq.
--
-- COMO CONFERIR ANTES DE APLICAR (dry-run)
--   1. Rode o script inteiro com a transacao ABERTA e troque `commit;` por
--      `rollback;` na ultima linha. Nada e efetivado; leia os SELECTs de
--      conferencia (distribuicao, ambiguos, sem correspondencia, previa).
--   2. Somente troque para `commit;` apos revisao e autorizacao expressa.
--
-- OBSERVACAO SOBRE OBJETOS TEMPORARIOS
--   As tabelas tmp_* sao TEMPORARIAS de sessao (pg_temp) e caem no commit/
--   rollback (ON COMMIT DROP). NAO alteram o schema nem os dados do Supabase.
--
-- PRE-REQUISITO: Migration 11 aplicada (tabelas territoriais) com o seed
--   territorial presente (municipio/bairro).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- ETAPA 1 — PRE-VALIDACAO BLOQUEANTE (V1): estrutura territorial presente.
-- Aborta a transacao se a Migration 11 nao estiver aplicada. Nada e alterado.
-- ----------------------------------------------------------------------------
do $$
declare
  v_missing text;
begin
  select string_agg(t, ', ' order by t)
    into v_missing
    from (values ('public.municipalities'),
                 ('public.neighborhoods'),
                 ('public.business_neighborhoods')) as x(t)
   where to_regclass(t) is null;

  if v_missing is not null then
    raise exception 'PRE-VALIDACAO V1: estrutura territorial ausente (%). Aplique a Migration 11.', v_missing;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- ETAPA 2 — CLASSIFICACAO (somente leitura; materializada em tabela temporaria)
--   Uma linha por estabelecimento, com a classificacao da correspondencia:
--     * exata               — texto legado == nome do bairro (trim);
--     * normalizada_segura  — normalizacao (caixa/acento/espaaco) resolve para
--                             EXATAMENTE UM bairro;
--     * ambigua             — normalizacao resolve para MAIS DE UM bairro;
--     * sem_correspondencia — nenhum bairro/municipio casou.
--   A normalizacao replica normalizeTerritoryText() do backend: remove acentos,
--   caixa baixa, qualquer separador -> hifen, apara hifens nas bordas.
-- ----------------------------------------------------------------------------
create temporary table tmp_backfill_classificacao on commit drop as
with
src as (
  select
    b.id as business_id,
    btrim(coalesce(b.neighborhood, '')) as legacy_neighborhood,
    btrim(coalesce(b.city, '')) as legacy_city,
    btrim(regexp_replace(
      translate(lower(btrim(coalesce(b.neighborhood, ''))),
        'áàâãäéèêëíìîïóòôõöúùûüçñ',
        'aaaaaeeeeiiiiooooouuuucn'),
      '[^a-z0-9]+', '-', 'g'), '-') as nh_token,
    btrim(regexp_replace(
      translate(lower(btrim(coalesce(b.city, ''))),
        'áàâãäéèêëíìîïóòôõöúùûüçñ',
        'aaaaaeeeeiiiiooooouuuucn'),
      '[^a-z0-9]+', '-', 'g'), '-') as city_token
  from public.businesses b
),
muni as (
  select
    m.id,
    m.slug,
    btrim(regexp_replace(
      translate(lower(btrim(m.name)),
        'áàâãäéèêëíìîïóòôõöúùûüçñ',
        'aaaaaeeeeiiiiooooouuuucn'),
      '[^a-z0-9]+', '-', 'g'), '-') as name_token
  from public.municipalities m
  where m.status = 'active'
),
match as (
  select
    s.business_id,
    n.id as neighborhood_id,
    (s.legacy_neighborhood = n.name) as exata
  from src s
  join muni m
    on (m.slug = s.city_token or m.name_token = s.city_token)
  join public.neighborhoods n
    on n.municipality_id = m.id
   and n.status = 'active'
   and s.nh_token <> ''
   -- Casamento por TOKEN INTEIRO no slug (ex.: 'nova-terra' em
   -- 'residencial-nova-terra'). Hifenizado nas bordas evita casar substring.
   and ('-' || n.slug || '-') like ('%-' || s.nh_token || '-%')
),
per_business as (
  select
    s.business_id,
    s.legacy_neighborhood,
    s.legacy_city,
    s.nh_token,
    count(mt.neighborhood_id) as match_count,
    count(*) filter (where mt.exata) as exata_count,
    -- uuid nao possui agregado min()/max(): usa-se array_agg (primeiro elemento).
    (array_agg(mt.neighborhood_id) filter (where mt.neighborhood_id is not null))[1] as sole_neighborhood_id
  from src s
  left join match mt on mt.business_id = s.business_id
  group by s.business_id, s.legacy_neighborhood, s.legacy_city, s.nh_token
)
select
  business_id,
  legacy_neighborhood,
  legacy_city,
  nh_token,
  match_count,
  sole_neighborhood_id,
  case
    when nh_token = '' then 'sem_correspondencia'
    when match_count = 0 then 'sem_correspondencia'
    when match_count > 1 then 'ambigua'
    when exata_count > 0 then 'exata'
    else 'normalizada_segura'
  end as classificacao
from per_business;

-- RELATORIO 1 — distribuicao das correspondencias (conferencia).
select classificacao, count(*) as total
  from tmp_backfill_classificacao
 group by classificacao
 order by total desc, classificacao;

-- ----------------------------------------------------------------------------
-- ETAPA 3 — PLANO DE BACKFILL (somente correspondencias SEGURAS e sem vinculo)
--   Deriva o plano da classificacao: apenas 'exata'/'normalizada_segura' e
--   somente para negocios que HOJE nao possuem nenhuma associacao.
-- ----------------------------------------------------------------------------
create temporary table tmp_backfill_plano on commit drop as
select
  c.business_id,
  c.sole_neighborhood_id as neighborhood_id,
  c.classificacao
from tmp_backfill_classificacao c
where c.classificacao in ('exata', 'normalizada_segura')
  and c.sole_neighborhood_id is not null
  and not exists (
    select 1
      from public.business_neighborhoods bn
     where bn.business_id = c.business_id
  );

-- RELATORIO 2 — registros AMBIGUOS ou SEM CORRESPONDENCIA (nao associados).
select business_id, legacy_neighborhood, legacy_city, match_count, classificacao
  from tmp_backfill_classificacao
 where classificacao in ('ambigua', 'sem_correspondencia')
 order by classificacao, legacy_neighborhood, business_id;

-- ----------------------------------------------------------------------------
-- ETAPA 4 — PRE-VALIDACOES BLOQUEANTES sobre o plano (antes do INSERT).
--   V2: no maximo um registro por negocio (garante um unico principal).
--   V3: todo bairro do plano existe e esta ATIVO.
--   V4: nenhum negocio do plano possui vinculo previo (reforca idempotencia).
-- ----------------------------------------------------------------------------
do $$
declare
  v_dup int;
  v_inactive int;
  v_prev int;
begin
  select count(*) into v_dup
    from (select business_id from tmp_backfill_plano
           group by business_id having count(*) > 1) d;
  if v_dup > 0 then
    raise exception 'PRE-VALIDACAO V2: % negocio(s) com mais de um bairro no plano.', v_dup;
  end if;

  select count(*) into v_inactive
    from tmp_backfill_plano p
    join public.neighborhoods n on n.id = p.neighborhood_id
   where n.status <> 'active';
  if v_inactive > 0 then
    raise exception 'PRE-VALIDACAO V3: % bairro(s) do plano inexistente(s) ou inativo(s).', v_inactive;
  end if;

  select count(*) into v_prev
    from tmp_backfill_plano p
    join public.business_neighborhoods bn on bn.business_id = p.business_id;
  if v_prev > 0 then
    raise exception 'PRE-VALIDACAO V4: % negocio(s) do plano ja possuem associacao.', v_prev;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- ETAPA 5 — BACKFILL IDEMPOTENTE.
--   Insere o plano em business_neighborhoods. Cada negocio recebe no maximo uma
--   linha (principal). ON CONFLICT DO NOTHING torna a operacao segura/idempotente.
--   Nenhum INSERT em municipalities/neighborhoods; nenhum UPDATE/DELETE.
-- ----------------------------------------------------------------------------
insert into public.business_neighborhoods (business_id, neighborhood_id, is_primary)
select p.business_id, p.neighborhood_id, true
  from tmp_backfill_plano p
on conflict (business_id, neighborhood_id) do nothing;

-- ----------------------------------------------------------------------------
-- ETAPA 6 — VERIFICACAO POS-EXECUCAO (conferencia).
-- ----------------------------------------------------------------------------
select
  (select count(*) from public.businesses) as total_estabelecimentos,
  (select count(*) from public.business_neighborhoods) as total_associacoes,
  (select count(distinct business_id) from public.business_neighborhoods) as negocios_associados,
  (select count(*) from public.business_neighborhoods where is_primary) as total_principais,
  (select count(*) from (
     select business_id from public.business_neighborhoods
      group by business_id having count(*) filter (where is_primary) > 1
   ) m) as negocios_com_dois_principais;

-- >>>>> DRY-RUN: troque `commit;` por `rollback;` para conferir sem efetivar. <<<<<
commit;

-- ============================================================================
-- FIM DO BACKFILL TERRITORIAL (PACOTE 4)
-- ============================================================================
