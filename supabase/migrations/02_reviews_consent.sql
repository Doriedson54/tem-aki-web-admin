-- ============================================================================
-- M2 — Avaliações: registro da manifestação de ciência
-- ----------------------------------------------------------------------------
-- Incremental e reversível. NÃO remove dados existentes.
-- author_public: o autor confirmou ciência de que o nome/apelido poderá ser
--                exibido publicamente junto à avaliação.
-- consent_at:    momento da manifestação.
-- ============================================================================

alter table public.reviews add column if not exists author_public boolean;
alter table public.reviews add column if not exists consent_at timestamptz;

comment on column public.reviews.author_public is 'Autor avisado de que o nome/apelido poderá ser exibido publicamente.';
comment on column public.reviews.consent_at is 'Momento em que o autor manifestou ciência do aviso de exposição pública.';

-- ----------------------------------------------------------------------------
-- Reversão (manual):
--   alter table public.reviews drop column if exists consent_at;
--   alter table public.reviews drop column if exists author_public;
-- ----------------------------------------------------------------------------
