-- ============================================================================
-- M3 — Testes de retenção de eventos (agregação idempotente + expurgo seguro)
-- ----------------------------------------------------------------------------
-- Executa SOMENTE dentro de uma transação revertida (ROLLBACK no final).
-- Não persiste dados e não altera a produção.
--
-- Pré-requisito: migração 03_business_events_retention.sql aplicada.
-- Uso: cole no SQL Editor do Supabase e execute. O resultado final deve ser a
-- mensagem "OK ...". Se houver erro, nada foi persistido (rollback).
--
-- Cobre:
--   A) agregação idempotente (1ª e 2ª execução iguais);
--   B) dia consolidado NÃO é reagregado (reprocessar não reduz totais);
--   C) expurgo seguro: agrega ANTES de excluir; exclui só dias consolidados;
--      não toca dias dentro da retenção; segunda execução não exclui de novo.
--
-- Observação: o INSERT é montado dinamicamente, adaptando-se ao tipo real das
-- colunas visitor_id e metadata (uuid/text, jsonb/json).
-- ============================================================================

begin;

-- Tipos reais das colunas, para o INSERT compatível.
create temp table _m3_cols on commit drop as
select
  (select format_type(a.atttypid, a.atttypmod)
     from pg_attribute a
     join pg_class c on c.oid = a.attrelid
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'business_events'
      and a.attname = 'visitor_id' and a.attnum > 0 and not a.attisdropped) as visitor_type,
  (select format_type(a.atttypid, a.atttypmod)
     from pg_attribute a
     join pg_class c on c.oid = a.attrelid
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'business_events'
      and a.attname = 'metadata' and a.attnum > 0 and not a.attisdropped) as metadata_type;

-- Reaproveita um estabelecimento real apenas como fixture (não cria cadastro).
create temp table _m3_biz on commit drop as
select id as business_id from public.businesses limit 1;

-- Helper de inserção de evento controlado.
create or replace function pg_temp.m3_insert_event(
  p_biz uuid, p_type text, p_visitor text, p_ts timestamptz
) returns void language plpgsql as $fn$
declare
  v_visitor_type text;
  v_meta_type text;
  v_sql text;
begin
  select visitor_type, metadata_type into v_visitor_type, v_meta_type from _m3_cols;

  if v_meta_type is null then
    v_sql := format(
      'insert into public.business_events (business_id, event_type, source, visitor_id, created_at) values (%L::uuid, %L, %L, %L::%s, %L::timestamptz)',
      p_biz, p_type, 'teste', p_visitor, v_visitor_type, p_ts);
  else
    v_sql := format(
      'insert into public.business_events (business_id, event_type, source, visitor_id, metadata, created_at) values (%L::uuid, %L, %L, %L::%s, %L::%s, %L::timestamptz)',
      p_biz, p_type, 'teste', p_visitor, v_visitor_type, '{}', v_meta_type, p_ts);
  end if;

  execute v_sql;
end;
$fn$;

-- ----------------------------------------------------------------------------
-- A) Agregação idempotente
-- ----------------------------------------------------------------------------
do $m3a$
declare
  v_biz uuid;
  v_affected_1 integer;
  v_affected_2 integer;
  v_pv_total integer; v_pv_unique integer;
  v_pc_total integer; v_pc_unique integer;
  v_rows integer;
  v_snapshot text;
begin
  select business_id into v_biz from _m3_biz;
  if v_biz is null then
    raise exception 'Nenhum estabelecimento encontrado para servir de fixture.';
  end if;

  -- profile_view: v1,v1,v2,v2,v3 -> 5/3 | phone_click: v1,v2 -> 2/2 | +1 no dia seguinte
  perform pg_temp.m3_insert_event(v_biz, 'profile_view', '11111111-1111-1111-1111-111111111111', '2099-01-01T10:00:00Z');
  perform pg_temp.m3_insert_event(v_biz, 'profile_view', '11111111-1111-1111-1111-111111111111', '2099-01-01T10:05:00Z');
  perform pg_temp.m3_insert_event(v_biz, 'profile_view', '22222222-2222-2222-2222-222222222222', '2099-01-01T11:00:00Z');
  perform pg_temp.m3_insert_event(v_biz, 'profile_view', '22222222-2222-2222-2222-222222222222', '2099-01-01T11:10:00Z');
  perform pg_temp.m3_insert_event(v_biz, 'profile_view', '33333333-3333-3333-3333-333333333333', '2099-01-01T12:00:00Z');
  perform pg_temp.m3_insert_event(v_biz, 'phone_click',  '11111111-1111-1111-1111-111111111111', '2099-01-01T13:00:00Z');
  perform pg_temp.m3_insert_event(v_biz, 'phone_click',  '22222222-2222-2222-2222-222222222222', '2099-01-01T13:30:00Z');
  perform pg_temp.m3_insert_event(v_biz, 'profile_view', '44444444-4444-4444-4444-444444444444', '2099-01-02T10:00:00Z');

  v_affected_1 := public.aggregate_business_events_day('2099-01-01');

  select total, unique_visitors into v_pv_total, v_pv_unique
    from public.business_event_daily
   where business_id = v_biz and event_type = 'profile_view' and day = '2099-01-01';
  select total, unique_visitors into v_pc_total, v_pc_unique
    from public.business_event_daily
   where business_id = v_biz and event_type = 'phone_click' and day = '2099-01-01';

  if v_pv_total <> 5 or v_pv_unique <> 3 then
    raise exception 'A profile_view inesperado: total=% unicos=% (esperado 5/3)', v_pv_total, v_pv_unique;
  end if;
  if v_pc_total <> 2 or v_pc_unique <> 2 then
    raise exception 'A phone_click inesperado: total=% unicos=% (esperado 2/2)', v_pc_total, v_pc_unique;
  end if;

  select count(*) into v_rows from public.business_event_daily
   where business_id = v_biz and day = '2099-01-01';
  if v_rows <> 2 then
    raise exception 'A agregados inesperados: % (esperado 2)', v_rows;
  end if;

  v_affected_2 := public.aggregate_business_events_day('2099-01-01');

  select string_agg(event_type || '=' || total || '/' || unique_visitors, ',' order by event_type)
    into v_snapshot
    from public.business_event_daily
   where business_id = v_biz and day = '2099-01-01';

  if v_affected_1 <> v_affected_2 then
    raise exception 'A afetados divergentes na reexecução: 1a=% 2a=%', v_affected_1, v_affected_2;
  end if;
  if v_snapshot <> 'phone_click=2/2,profile_view=5/3' then
    raise exception 'A agregado divergente na reexecução: %', v_snapshot;
  end if;

  raise notice 'A OK idempotente | profile_view 5/3 | phone_click 2/2 | afetados=%', v_affected_1;
end
$m3a$;

-- ----------------------------------------------------------------------------
-- B) Dia consolidado não é reagregado (reprocessar não reduz totais)
-- ----------------------------------------------------------------------------
do $m3b$
declare
  v_biz uuid;
  v_day date := '2099-03-03';
  v_before integer;
  v_after integer;
  v_aff integer;
begin
  select business_id into v_biz from _m3_biz;

  perform pg_temp.m3_insert_event(v_biz, 'profile_view', 'aaaaaaaa-0000-0000-0000-000000000001', '2099-03-03T09:00:00Z');
  perform pg_temp.m3_insert_event(v_biz, 'profile_view', 'aaaaaaaa-0000-0000-0000-000000000002', '2099-03-03T09:05:00Z');
  perform pg_temp.m3_insert_event(v_biz, 'profile_view', 'aaaaaaaa-0000-0000-0000-000000000001', '2099-03-03T09:10:00Z');

  perform public.aggregate_business_events_day(v_day);

  select total into v_before from public.business_event_daily
   where business_id = v_biz and event_type = 'profile_view' and day = v_day;
  if v_before <> 3 then
    raise exception 'B total inicial inesperado: % (esperado 3)', v_before;
  end if;

  -- Simula a consolidação + exclusão (o que o expurgo seguro faz).
  insert into public.business_event_daily_consolidation (day) values (v_day)
    on conflict (day) do nothing;
  delete from public.business_events where (created_at at time zone 'UTC')::date = v_day;

  -- Reprocessar um dia consolidado NÃO pode reduzir o total.
  v_aff := public.aggregate_business_events_day(v_day);
  if v_aff <> 0 then
    raise exception 'B reagregação de dia consolidado retornou % (esperado 0)', v_aff;
  end if;

  select total into v_after from public.business_event_daily
   where business_id = v_biz and event_type = 'profile_view' and day = v_day;
  if v_after <> v_before then
    raise exception 'B total alterado após reagregação: antes=% depois=%', v_before, v_after;
  end if;

  raise notice 'B OK dia consolidado preservado | total=%', v_after;
end
$m3b$;

-- ----------------------------------------------------------------------------
-- C) Expurgo seguro (agrega antes de excluir; só dias consolidados; corte UTC)
-- ----------------------------------------------------------------------------
do $m3c$
declare
  v_biz uuid;
  v_today date := (now() at time zone 'UTC')::date;
  v_pv integer; v_pv_u integer;
  v_pc integer; v_pc_u integer;
  v_old_left integer;
  v_today_left integer;
  v_first integer;
  v_second integer;
  v_ledger integer;
begin
  select business_id into v_biz from _m3_biz;

  -- Dia antigo 2000-01-01: profile_view v1,v1,v2 -> 3/2
  perform pg_temp.m3_insert_event(v_biz, 'profile_view', 'bbbbbbbb-0000-0000-0000-000000000001', '2000-01-01T08:00:00Z');
  perform pg_temp.m3_insert_event(v_biz, 'profile_view', 'bbbbbbbb-0000-0000-0000-000000000001', '2000-01-01T08:30:00Z');
  perform pg_temp.m3_insert_event(v_biz, 'profile_view', 'bbbbbbbb-0000-0000-0000-000000000002', '2000-01-01T09:00:00Z');
  -- Dia antigo 2000-01-02: phone_click v1,v2 -> 2/2
  perform pg_temp.m3_insert_event(v_biz, 'phone_click',  'bbbbbbbb-0000-0000-0000-000000000001', '2000-01-02T08:00:00Z');
  perform pg_temp.m3_insert_event(v_biz, 'phone_click',  'bbbbbbbb-0000-0000-0000-000000000002', '2000-01-02T09:00:00Z');
  -- Controle dentro da retenção (hoje UTC): NÃO pode ser excluído.
  perform pg_temp.m3_insert_event(v_biz, 'profile_view', 'cccccccc-0000-0000-0000-000000000001', v_today::text || 'T03:00:00Z');

  v_first := public.purge_business_events_older_than(90);

  -- Dias antigos consolidados.
  select count(*) into v_ledger from public.business_event_daily_consolidation
   where day in ('2000-01-01','2000-01-02');
  if v_ledger <> 2 then
    raise exception 'C dias antigos não consolidados: % (esperado 2)', v_ledger;
  end if;

  -- Agregados preservados com os totais corretos.
  select total, unique_visitors into v_pv, v_pv_u
    from public.business_event_daily
   where business_id = v_biz and event_type='profile_view' and day='2000-01-01';
  select total, unique_visitors into v_pc, v_pc_u
    from public.business_event_daily
   where business_id = v_biz and event_type='phone_click' and day='2000-01-02';
  if v_pv <> 3 or v_pv_u <> 2 or v_pc <> 2 or v_pc_u <> 2 then
    raise exception 'C agregados antigos inesperados: pv=%/% pc=%/%', v_pv, v_pv_u, v_pc, v_pc_u;
  end if;

  -- Eventos antigos excluídos.
  select count(*) into v_old_left from public.business_events
   where (created_at at time zone 'UTC')::date in ('2000-01-01','2000-01-02');
  if v_old_left <> 0 then
    raise exception 'C eventos antigos não excluídos: %', v_old_left;
  end if;

  -- Eventos dentro da retenção preservados.
  select count(*) into v_today_left from public.business_events
   where (created_at at time zone 'UTC')::date = v_today;
  if v_today_left < 1 then
    raise exception 'C eventos dentro da retenção foram removidos: %', v_today_left;
  end if;

  -- Segunda execução não exclui novamente.
  v_second := public.purge_business_events_older_than(90);
  if v_second <> 0 then
    raise exception 'C expurgo não idempotente: segunda execução excluiu %', v_second;
  end if;

  -- Agregados continuam intactos após a segunda execução.
  select total into v_pv from public.business_event_daily
   where business_id = v_biz and event_type='profile_view' and day='2000-01-01';
  if v_pv <> 3 then
    raise exception 'C total antigo alterado após 2ª execução: %', v_pv;
  end if;

  raise notice 'C OK expurgo seguro | excluídos 1ª=%, 2ª=% | agregados preservados', v_first, v_second;
end
$m3c$;

raise notice 'OK testes de retenção concluídos (A idempotência, B consolidação, C expurgo seguro).';

-- Reverte tudo: nenhum dado de produção é alterado.
rollback;
