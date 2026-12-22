-- ============================================================================
-- M11 — ROLLBACK da estrutura territorial multibairro
-- ----------------------------------------------------------------------------
-- Reverte SOMENTE os objetos criados por 11_multibairro_territorial.sql.
-- Ordem inversa das dependencias (filhas antes das pais):
--   1. business_neighborhoods (FK para businesses e neighborhoods)
--   2. neighborhoods         (FK para municipalities)
--   3. municipalities        (raiz)
--
-- Os indices, as constraints e os triggers de updated_at associados sao
-- removidos automaticamente com o DROP das tabelas.
--
-- IMPORTANTE:
--   * DROP de tabela REMOVE os DADOS territoriais e as associacoes existentes.
--     Se ja houver associacoes efetivadas, isto e DESTRUTIVO — aplicar somente
--     com autorizacao expressa e backup validado.
--   * NAO altera public.businesses nem qualquer dado financeiro/historico,
--     avaliacao, favorito, evento ou estatistica.
--   * Usa IF EXISTS: reaplicar o rollback e no-op.
--   * Este arquivo NAO deve ser aplicado automaticamente; uso manual, sob
--     autorizacao.
-- ============================================================================

begin;

drop table if exists public.business_neighborhoods;
drop table if exists public.neighborhoods;
drop table if exists public.municipalities;

commit;

-- ============================================================================
-- FIM DO ROLLBACK DA MIGRATION 11
-- ============================================================================
