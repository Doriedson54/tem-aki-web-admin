-- ============================================================================
-- Encerramento seguro de contas e estabelecimentos
-- ----------------------------------------------------------------------------
-- Esta migração é ESTRITAMENTE ADITIVA (apenas `add column if not exists`).
-- Nenhuma exclusão física é executada aqui.
--
-- Distinguem-se os estados de ciclo de vida:
--   * active       — em operação normal (visível quando status = 'active');
--   * suspended    — suspensão administrativa (oculto; reversível);
--   * deactivated  — desativação a pedido do responsável (oculto; reversível);
--   * closed       — encerramento (oculto; dados preservados até eventual
--                    exclusão física, que só ocorre com autorização expressa).
--
-- O campo `status` de `businesses` continua controlando a VISIBILIDADE pública
-- (somente `status = 'active'` aparece na vitrine). O `lifecycle_state` registra
-- a NATUREZA do estado. O backend mantém os dois coerentes em um único ponto.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Estabelecimentos (businesses)
-- ----------------------------------------------------------------------------
alter table public.businesses
  add column if not exists lifecycle_state text not null default 'active';

alter table public.businesses
  add column if not exists lifecycle_updated_at timestamptz;

alter table public.businesses
  add column if not exists lifecycle_reason text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'businesses'
      and con.conname = 'businesses_lifecycle_state_check'
  ) then
    alter table public.businesses
      add constraint businesses_lifecycle_state_check
      check (lifecycle_state in ('active', 'suspended', 'deactivated', 'closed'));
  end if;
end $$;

create index if not exists businesses_lifecycle_state_idx on public.businesses (lifecycle_state);

-- ----------------------------------------------------------------------------
-- Contas (profiles)
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists status text not null default 'active';

alter table public.profiles
  add column if not exists lifecycle_updated_at timestamptz;

alter table public.profiles
  add column if not exists closed_at timestamptz;

alter table public.profiles
  add column if not exists lifecycle_reason text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'profiles'
      and con.conname = 'profiles_status_check'
  ) then
    alter table public.profiles
      add constraint profiles_status_check
      check (status in ('active', 'suspended', 'deactivated', 'closed'));
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- Reversão (manual, SOMENTE se necessário):
--   alter table public.profiles drop constraint if exists profiles_status_check;
--   alter table public.profiles drop column if exists lifecycle_reason;
--   alter table public.profiles drop column if exists closed_at;
--   alter table public.profiles drop column if exists lifecycle_updated_at;
--   alter table public.profiles drop column if exists status;
--   alter table public.businesses drop constraint if exists businesses_lifecycle_state_check;
--   alter table public.businesses drop column if exists lifecycle_reason;
--   alter table public.businesses drop column if exists lifecycle_updated_at;
--   alter table public.businesses drop column if exists lifecycle_state;
--   drop index if exists public.businesses_lifecycle_state_idx;
-- ----------------------------------------------------------------------------
