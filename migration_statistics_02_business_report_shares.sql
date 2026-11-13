-- =====================================================================
-- MIGRATION 02 — Modulo de Estatisticas e Relatorios
-- Tabela: public.business_report_shares
-- Objetivo: controlar links seguros de compartilhamento de relatorios
-- de desempenho por estabelecimento.
--
-- Nao armazena o token original: apenas o hash SHA-256.
-- RLS habilitada SEM policies publicas: acesso somente pelo backend.
--
-- Idempotente e aditiva.
--
-- IMPORTANTE: aplicar MANUALMENTE no Supabase SQL Editor.
-- Ordem de execucao: 2 de 2.
-- =====================================================================

BEGIN;

create table if not exists public.business_report_shares (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  token_hash text not null unique,
  created_by uuid null,
  period_start timestamptz null,
  period_end timestamptz null,
  period_preset text null,
  granularity text null,
  selected_metrics jsonb not null default '[]'::jsonb,
  expires_at timestamptz null,
  revoked_at timestamptz null,
  created_at timestamptz not null default now()
);

comment on table public.business_report_shares is
  'Links seguros de compartilhamento de relatorio de desempenho por estabelecimento. Guarda apenas o hash SHA-256 do token.';

comment on column public.business_report_shares.token_hash is
  'Hash SHA-256 do token secreto entregue ao administrador. O token original nunca e armazenado.';

comment on column public.business_report_shares.selected_metrics is
  'Lista de indicadores autorizados para exibicao na pagina compartilhada.';

create index if not exists business_report_shares_business_id_idx
  on public.business_report_shares (business_id);

-- Obs.: a coluna token_hash ja possui restricao UNIQUE, que cria o indice
-- unico necessario para as buscas por token. Nao criar indice duplicado.

create index if not exists business_report_shares_expires_at_idx
  on public.business_report_shares (expires_at);

alter table if exists public.business_report_shares enable row level security;
-- Sem policies: leitura e escrita exclusivamente pelo backend (service_role).

COMMIT;
