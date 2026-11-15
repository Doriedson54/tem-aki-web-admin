-- ============================================================================
-- M3 — Eventos: agregados diários anonimizados + retenção segura (90 dias)
-- ----------------------------------------------------------------------------
-- Esta migração CRIA a estrutura de agregados, o registro de consolidação e as
-- rotinas. NÃO executa nenhum expurgo.
--
-- Arquitetura de retenção (correção definitiva):
--   * o expurgo trabalha por DIAS UTC COMPLETOS, nunca por hora arbitrária;
--   * todos os dias elegíveis são AGREGADOS antes de qualquer exclusão;
--   * um dia só recebe exclusão depois de agregado e marcado como consolidado
--     em business_event_daily_consolidation;
--   * um dia consolidado NÃO é reagregado (reprocessar não reduz os totais);
--   * execuções concorrentes são serializadas por advisory lock;
--   * a rotina é uma transação única: falha => rollback => retomada segura.
--
-- O primeiro expurgo só deve ocorrer após: backup disponível, validação da
-- idempotência (ver supabase/tests/03_business_events_idempotency.sql) e
-- conferência expressa do SQL, conforme autorização da FASE FINAL.
-- ============================================================================

-- Agregados diários anonimizados (sem identificadores de visitante).
create table if not exists public.business_event_daily (
  business_id uuid not null references public.businesses(id) on delete cascade,
  event_type text not null,
  day date not null,
  total integer not null default 0,
  unique_visitors integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint business_event_daily_pk primary key (business_id, event_type, day)
);

alter table public.business_event_daily enable row level security;
-- Sem políticas: apenas a service_role (backend) acessa a tabela.

create index if not exists business_event_daily_day_idx on public.business_event_daily (day);

-- ----------------------------------------------------------------------------
-- Registro de consolidação: marca os dias UTC já agregados e cujos eventos
-- individuais podem ser eliminados. Impede que um dia consolidado seja
-- reagregado (o que reduziria os totais a partir de eventos já excluídos).
-- ----------------------------------------------------------------------------
create table if not exists public.business_event_daily_consolidation (
  day date not null primary key,
  consolidated_at timestamptz not null default now(),
  events_deleted integer not null default 0
);

alter table public.business_event_daily_consolidation enable row level security;
-- Sem políticas: apenas a service_role (backend) acessa a tabela.

-- ----------------------------------------------------------------------------
-- Agregação diária IDEMPOTENTE e PROTEGIDA.
-- Recalcula os totais de um dia UTC a partir de business_events e grava/atualiza
-- o agregado. Executar duas vezes para o mesmo dia produz o mesmo resultado.
-- Se o dia já foi consolidado (eventos eliminados), NÃO reagrega — retorna 0 —
-- para não reduzir totais legítimos.
-- ----------------------------------------------------------------------------
create or replace function public.aggregate_business_events_day(p_day date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_affected integer := 0;
  v_consolidated boolean := false;
begin
  if p_day is null then
    raise exception 'p_day é obrigatório';
  end if;

  select exists (
    select 1 from public.business_event_daily_consolidation c where c.day = p_day
  ) into v_consolidated;

  if v_consolidated then
    return 0;
  end if;

  insert into public.business_event_daily (business_id, event_type, day, total, unique_visitors, updated_at)
  select
    be.business_id,
    be.event_type,
    (be.created_at at time zone 'UTC')::date as day,
    count(*)::int as total,
    count(distinct be.visitor_id)::int as unique_visitors,
    now()
  from public.business_events be
  where (be.created_at at time zone 'UTC')::date = p_day
  group by be.business_id, be.event_type
  on conflict (business_id, event_type, day) do update
    set total = excluded.total,
        unique_visitors = excluded.unique_visitors,
        updated_at = now();

  get diagnostics v_affected = row_count;
  return v_affected;
end;
$$;

-- ----------------------------------------------------------------------------
-- Expurgo seguro (retenção de 90 dias).
-- NÃO é agendado nem executado automaticamente. Deve ser chamado manualmente
-- pelo backend, com confirmação expressa e backup prévio.
--
-- Garantias:
--   1. FASE 1 agrega e marca como consolidado TODOS os dias elegíveis;
--   2. FASE 2 exclui eventos SOMENTE dos dias já consolidados;
--   3. dias mais novos que o corte nunca são tocados;
--   4. dias já consolidados não são reagregados (totais preservados);
--   5. a rotina é atômica: falha => rollback total => retomada segura.
-- ----------------------------------------------------------------------------
create or replace function public.purge_business_events_older_than(p_days integer default 90)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today_utc date;
  v_cutoff date;
  v_day date;
  v_deleted_day integer := 0;
  v_deleted_total integer := 0;
begin
  if p_days is null or p_days < 1 then
    raise exception 'p_days deve ser >= 1';
  end if;

  -- Serializa execuções concorrentes sobre o mesmo recurso.
  perform pg_advisory_xact_lock(hashtext('business_events_purge'));

  v_today_utc := (now() at time zone 'UTC')::date;
  -- Mantém até `p_days` dias completos; só dias MAIS ANTIGOS que o corte saem.
  v_cutoff := v_today_utc - p_days;

  -- FASE 1 — agregar e marcar TODOS os dias elegíveis, antes de excluir.
  for v_day in
    select d
    from (
      select distinct (created_at at time zone 'UTC')::date as d
      from public.business_events
    ) t
    where t.d < v_cutoff
      and not exists (
        select 1 from public.business_event_daily_consolidation c where c.day = t.d
      )
    order by d
  loop
    perform public.aggregate_business_events_day(v_day);

    insert into public.business_event_daily_consolidation (day, consolidated_at, events_deleted)
    values (v_day, now(), 0)
    on conflict (day) do nothing;
  end loop;

  -- FASE 2 — excluir eventos SOMENTE dos dias já consolidados.
  for v_day in
    select c.day from public.business_event_daily_consolidation c order by c.day
  loop
    delete from public.business_events
     where (created_at at time zone 'UTC')::date = v_day;

    get diagnostics v_deleted_day = row_count;

    if v_deleted_day > 0 then
      update public.business_event_daily_consolidation
         set events_deleted = v_deleted_day
       where day = v_day;

      v_deleted_total := v_deleted_total + v_deleted_day;
    end if;
  end loop;

  return v_deleted_total;
end;
$$;

-- Apenas a service_role (backend) pode executar as rotinas.
revoke all on function public.aggregate_business_events_day(date) from public, anon, authenticated;
revoke all on function public.purge_business_events_older_than(integer) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Conferência ANTES do expurgo (SQL somente-leitura — NÃO executa exclusão):
--
--   -- 1) quantos eventos e em quais dias seriam excluídos (dias > 90 dias):
--   select (created_at at time zone 'UTC')::date as day, count(*) as events
--     from public.business_events
--    where (created_at at time zone 'UTC')::date
--          < ((now() at time zone 'UTC')::date - 90)
--    group by 1
--    order by 1;
--
--   -- 2) totais já agregados por dia (após rodar a FASE 1 manualmente):
--   select day, sum(total) as total, sum(unique_visitors) as unique_visitors
--     from public.business_event_daily
--    group by day
--    order by day;
--
--   -- 3) execução controlada (após backup e conferência):
--   select public.purge_business_events_older_than(90);
--
-- Reversão (manual):
--   drop function if exists public.purge_business_events_older_than(integer);
--   drop function if exists public.aggregate_business_events_day(date);
--   drop table if exists public.business_event_daily_consolidation;
--   drop table if exists public.business_event_daily;
-- ----------------------------------------------------------------------------
