-- ============================================================================
-- M9 — Vencimento da taxa de manutenção: dia 10 (era dia 15)
-- ----------------------------------------------------------------------------
-- Finalidade:
--   Atualizar a regra de vencimento da Taxa de Manutenção de todos os
--   estabelecimentos: o vencimento passa do dia 15 para o dia 10, mantendo a
--   tolerância de 5 dias corridos (último dia para pagamento sem suspensão =
--   dia 15, inclusive) e a suspensão por inadimplência a partir do dia 16.
--
--   Esta migração mantém SIMMÉTRICAS as três fontes de verdade:
--     * Constantes de código em `server/billing.ts`
--       (BILLING_DUE_DAY=10, BILLING_TOLERANCE_DAYS=5, BILLING_SUSPENSION_DAY=16);
--     * CHECK constraints e defaults da tabela `public.billing_settings`;
--     * Registro singleton persistido em `public.billing_settings` (que tem
--       precedência sobre os valores padrão do código no endpoint de resumo).
--
-- Escopo (aditivo):
--   * Remove e recria APENAS os CHECK constraints de calendário de
--     `public.billing_settings` (due_day / tolerance_days / suspension_day),
--     agora fixando 10 / 5 / 16.
--   * Ajusta os DEFAULTS das três colunas para 10 / 5 / 16.
--   * Migra o registro singleton de `public.billing_settings` (se existir).
--   * NÃO altera `amount_cents` (permanece R$ 20,00 = 2000).
--   * NÃO altera `public.business_invoices` nem `public.invoice_payments`:
--     faturas e pagamentos históricos são preservados integralmente, inclusive
--     seus vencimentos já gravados.
--   * NÃO cria/remove tabelas, colunas, funções, triggers, policies ou índices.
--
-- Compatibilidade e idempotência:
--   * `drop constraint if exists` + `add constraint` → reaplicar é no-op
--     (os constraints são recriados com a mesma definição).
--   * `alter column ... set default` é idempotente.
--   * O UPDATE do singleton é condicionado aos valores antigos (no-op quando já
--     migrado), preservando o restante da linha (Pix, auditoria de atualização).
--   * Ordem transacional: remove constraints antigos → ajusta defaults →
--     migra o singleton → recria constraints novos. Assim, a validação dos
--     constraints novos enxerga apenas registros já migrados.
--
-- Segurança:
--   * Nenhuma credencial, token ou chave Pix é lida, alterada ou exposta.
--   * Nenhum acesso a dados do Supabase é feito por esta tarefa: o SQL é
--     entregue para revisão e aplicação manual autorizada.
--   * Preserva integralmente a trilha de auditoria existente.
-- ============================================================================

begin;

-- 1. Remove os CHECK constraints que fixavam os valores comerciais antigos.
alter table public.billing_settings
  drop constraint if exists billing_settings_due_day_check;
alter table public.billing_settings
  drop constraint if exists billing_settings_tolerance_days_check;
alter table public.billing_settings
  drop constraint if exists billing_settings_suspension_day_check;

-- 2. Ajusta os defaults das colunas de calendário (vencimento dia 10 / dia 16).
alter table public.billing_settings
  alter column due_day set default 10;
alter table public.billing_settings
  alter column tolerance_days set default 5;
alter table public.billing_settings
  alter column suspension_day set default 16;

-- 3. Migra o registro singleton persistido (configuração com precedência sobre
--    os padrões do código). Não toca em amount_cents nem nos campos de Pix.
update public.billing_settings
   set due_day = 10,
       tolerance_days = 5,
       suspension_day = 16
 where due_day <> 10
    or tolerance_days <> 5
    or suspension_day <> 16;

-- 4. Recria os CHECK constraints com os novos valores.
alter table public.billing_settings
  add constraint billing_settings_due_day_check check (due_day = 10);
alter table public.billing_settings
  add constraint billing_settings_tolerance_days_check check (tolerance_days = 5);
alter table public.billing_settings
  add constraint billing_settings_suspension_day_check check (suspension_day = 16);

commit;
