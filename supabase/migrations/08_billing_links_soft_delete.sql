-- ============================================================================
-- M8 — Exclusão lógica de links financeiros (soft delete)
-- ----------------------------------------------------------------------------
-- Finalidade:
--   Suportar a MELHORIA A da FASE 4.5 (§3.4): permitir que o administrador
--   "exclua" um link financeiro SEM apagar o registro. A listagem principal
--   deve deixar de exibir o link, mas pagamentos, faturas, histórico e a
--   auditoria anterior permanecem intactos. O DELETE físico é proibido.
--
--   O modelo atual (`business_payment_links`, Migration 06) só possui
--   `revoked_at` (revogação lógica). Revogar é diferente de excluir: um link
--   revogado continua visível na listagem. É necessário um marcador próprio.
--
-- Escopo:
--   * Adiciona a coluna `deleted_at timestamptz NULL` em
--     `public.business_payment_links`.
--   * Adiciona um índice parcial para a listagem (não excluídos).
--   * NÃO cria tabelas.
--   * NÃO modifica as Migrations 06 e 07 nem qualquer objeto existente.
--   * NÃO altera dados existentes.
--   * NÃO executa DELETE físico de nenhum registro.
--
-- Compatibilidade:
--   * `add column if not exists` — reaplicar é no-op.
--   * Coluna anulável, sem default: registros existentes permanecem válidos
--     (NULL = ativo na listagem), preservando integralmente o comportamento
--     anterior.
--   * O código da aplicação só filtra/grava `deleted_at` após esta migração
--     estar aplicada (ver plano de validação abaixo).
--
-- Semântica:
--   deleted_at IS NULL     → registro presente na listagem (ativo ou revogado)
--   deleted_at IS NOT NULL → registro excluído logicamente; oculto da listagem
--                            principal e incapaz de gerar novas sessões.
--
-- Segurança:
--   * Nenhum token/hash é exposto ou alterado.
--   * A coluna não é gravável por anon/authenticated (RLS já ativo na tabela);
--     as operações continuam exclusivamente pelo backend com service_role.
--
-- Idempotência da migração:
--   `add column if not exists` + `create index if not exists`: reaplicar é
--   no-op compatível.
--
-- Pré-requisitos: Migration 06 aplicada e validada.
--
-- Plano de aplicação (execução pelo responsável, fora desta fase):
--   1. Aplicar em ambiente de teste/preview primeiro.
--   2. Confirmar: \d public.business_payment_links (coluna deleted_at presente,
--      anulável, sem default).
--   3. Confirmar: SELECT count(*) FROM public.business_payment_links
--      WHERE deleted_at IS NOT NULL;  -- esperado: 0 (nenhum dado alterado)
--   4. Confirmar que a listagem (GET /api/billing/links) continua retornando
--      os mesmos registros de antes (todos com deleted_at NULL).
--
-- Plano de rollback (manual, SOMENTE se necessário):
--   begin;
--     drop index if exists public.business_payment_links_live_business_idx;
--     alter table public.business_payment_links drop column if exists deleted_at;
--   commit;
--   Observação: o rollback só é seguro se nenhum registro tiver sido excluído
--   logicamente; caso contrário, os sinais de exclusão serão perdidos.
--
-- ATENÇÃO: NÃO aplicar esta migração em produção nesta fase (FASE 4.5).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Coluna de exclusão lógica
-- ----------------------------------------------------------------------------
alter table public.business_payment_links
  add column if not exists deleted_at timestamptz;

comment on column public.business_payment_links.deleted_at is
  'Exclusão lógica (FASE 4.5 §3.4). NULL = presente na listagem; não-NULL = excluído logicamente, oculto da listagem principal e sem gerar novas sessões. Nunca há DELETE físico.';

-- ----------------------------------------------------------------------------
-- Índice parcial para a listagem principal
-- ----------------------------------------------------------------------------
-- A listagem filtra por deleted_at IS NULL (opcionalmente por business_id) e
-- ordena por created_at DESC. O índice parcial cobre exatamente esse acesso.
create index if not exists business_payment_links_live_business_idx
  on public.business_payment_links (business_id, created_at desc)
  where deleted_at is null;

commit;
