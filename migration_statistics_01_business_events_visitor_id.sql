-- =====================================================================
-- MIGRATION 01 — Modulo de Estatisticas e Relatorios
-- Tabela: public.business_events
-- Objetivo: identificacao anonima de visitantes (visitor_id) e indices
-- de apoio para consultas agregadas por periodo.
--
-- Idempotente e aditiva: pode ser executada mais de uma vez sem efeito
-- colateral e sem perda de dados.
--
-- IMPORTANTE: aplicar MANUALMENTE no Supabase SQL Editor.
-- Ordem de execucao: 1 de 2.
-- =====================================================================

BEGIN;

-- Identificador anonimo do visitante (uuid aleatorio gerado no navegador,
-- sem qualquer dado pessoal). Nulo para registros historicos anteriores.
alter table if exists public.business_events
  add column if not exists visitor_id uuid null;

comment on column public.business_events.visitor_id is
  'Identificador anonimo e aleatorio do visitante, gerado no navegador (localStorage). Nao contem dados pessoais. Nulo nos registros anteriores a implantacao.';

-- Indice de apoio para contagem de visitantes unicos.
create index if not exists business_events_visitor_id_idx
  on public.business_events (visitor_id);

-- Indice de apoio para consultas por tipo de evento dentro de um periodo.
create index if not exists business_events_event_type_created_at_idx
  on public.business_events (event_type, created_at desc);

-- Indice de apoio para consultas por estabelecimento dentro de um periodo.
create index if not exists business_events_business_id_created_at_idx
  on public.business_events (business_id, created_at desc);

-- A RLS ja esta habilitada para public.business_events (ver
-- migration_reviews_events.sql) e NAO possui policies publicas:
-- o acesso ocorre exclusivamente pelo backend (service_role).
alter table if exists public.business_events enable row level security;

COMMIT;
