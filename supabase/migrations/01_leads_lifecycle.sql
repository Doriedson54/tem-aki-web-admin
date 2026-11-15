-- ============================================================================
-- M1 — Leads: ciclo de atendimento, conclusão explícita e anonimização
-- ----------------------------------------------------------------------------
-- Incremental e reversível. NÃO remove dados existentes.
-- Após a conclusão do atendimento, o endpoint administrativo grava
-- name = null, whatsapp = null, status = 'concluido' e anonymized_at = now(),
-- preservando apenas estatísticas anonimizadas (contagens).
-- ============================================================================

alter table public.leads add column if not exists status text not null default 'novo';
alter table public.leads add column if not exists closed_at timestamptz;
alter table public.leads add column if not exists anonymized_at timestamptz;

-- Permite anonimizar nome e WhatsApp após a conclusão do atendimento.
alter table public.leads alter column name drop not null;
alter table public.leads alter column whatsapp drop not null;

-- Restringe os estados possíveis do ciclo de atendimento.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'leads_status_check') then
    alter table public.leads
      add constraint leads_status_check
      check (status in ('novo', 'em_atendimento', 'concluido'));
  end if;
end $$;

create index if not exists leads_status_idx on public.leads (status);

-- ----------------------------------------------------------------------------
-- Reversão (manual):
--   alter table public.leads drop constraint if exists leads_status_check;
--   drop index if exists public.leads_status_idx;
--   alter table public.leads drop column if exists anonymized_at;
--   alter table public.leads drop column if exists closed_at;
--   alter table public.leads drop column if exists status;
--   alter table public.leads alter column name set not null;
--   alter table public.leads alter column whatsapp set not null;
--   (restaurar NOT NULL exige que não existam registros anonimizados)
-- ----------------------------------------------------------------------------
