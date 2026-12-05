-- ============================================================================
-- M7 — Confirmação transacional de pagamento de mensalidade
-- ----------------------------------------------------------------------------
-- Finalidade:
--   Disponibilizar uma FUNÇÃO TRANSACIONAL no banco para a confirmação manual
--   de pagamento (FASE 4.2, §8.2). O cliente Supabase JS (REST/PostgREST) NÃO
--   executa transações multi-statement e o projeto não possui pool `pg`; sem
--   uma função no banco, a confirmação deixaria de ser atômica — inserir o
--   pagamento em `invoice_payments` e atualizar `business_invoices` em
--   operações separadas, o que a especificação proíbe explicitamente.
--
--   Esta função é a menor alteração estrutural capaz de garantir a atomicidade
--   exigida ("transação no servidor ou função transacional no banco, conforme
--   a arquitetura atual"). Segue o padrão já usado pelas Migrations 03 e 05
--   (funções SECURITY DEFINER invocadas via `supabase.rpc`).
--
-- Escopo:
--   * NÃO cria tabelas, colunas, índices ou triggers.
--   * NÃO modifica a Migration 06 nem qualquer objeto existente.
--   * NÃO altera dados existentes.
--
-- Garantias da confirmação (executada em uma única transação):
--   1. valida a existência da fatura (SELECT ... FOR UPDATE — serializa a
--      operação por fatura, impedindo confirmação duplicada sob concorrência);
--   2. valida o valor integral (R$ 20,00 = 2000 centavos);
--   3. recusa fatura já paga / não receptível (open/overdue apenas);
--   4. recusa confirmação duplicada (checagem explícita + índice único parcial
--      `invoice_payments_confirmed_uq` da Migration 06 como salvaguarda final);
--   5. preserva a integridade das FKs compostas (invoice_id, business_id
--      derivados da própria fatura — impossível associar à empresa errada);
--   6. insere o pagamento em `invoice_payments`;
--   7. atualiza a fatura (`status = 'paid'`, `paid_at`, `updated_at`);
--   8. registra a operação em `billing_audit_log`.
--   Ao final, COMMIT atômico: ou tudo acontece, ou nada acontece.
--
-- Segurança:
--   * SECURITY DEFINER com search_path = pg_catalog (resolução segura).
--   * EXECUTE revogado de PUBLIC/anon/authenticated; concedido só a service_role.
--   * Não grava tokens, chaves ou credenciais na auditoria.
--
-- Idempotência da migração:
--   CREATE OR REPLACE FUNCTION: reaplicar é no-op compatível.
--
-- Pré-requisitos: Migration 06 aplicada e validada.
--
-- Reversão (manual, SOMENTE se necessário):
--   drop function if exists public.confirm_billing_payment(uuid, date, uuid, text, text, text);
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Confirmação atômica de pagamento de uma fatura
-- ----------------------------------------------------------------------------
-- Parâmetros:
--   p_invoice_id   — fatura a confirmar (obrigatório)
--   p_credit_date  — data do crédito bancário (obrigatório; não pode ser futura)
--   p_confirmed_by — administrador responsável (profiles.id; obrigatório)
--   p_notes        — observação/referência (opcional)
--   p_payer_name   — nome do pagador (opcional)
--   p_pix_txid     — referência do Pix (opcional)
--
-- Códigos de erro (mapeados no backend):
--   P0002 — fatura inexistente
--   P0001 — fatura em situação não receptível
--   22023 — parâmetros inválidos (valor, data futura)
--   23505 — pagamento já confirmado para a fatura (duplicidade)
-- ----------------------------------------------------------------------------
create or replace function public.confirm_billing_payment(
  p_invoice_id uuid,
  p_credit_date date,
  p_confirmed_by uuid,
  p_notes text default null,
  p_payer_name text default null,
  p_pix_txid text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_invoice    public.business_invoices%rowtype;
  v_payment_id uuid;
  v_confirmed_at timestamptz;
  v_amount     integer := 2000;
  v_notes      text;
  v_payer      text;
  v_txid       text;
begin
  if p_invoice_id is null then
    raise exception 'Fatura obrigatoria.' using errcode = '22023';
  end if;
  if p_confirmed_by is null then
    raise exception 'Responsavel pela confirmacao obrigatorio.' using errcode = '22023';
  end if;
  if p_credit_date is null then
    raise exception 'Data do recebimento obrigatoria.' using errcode = '22023';
  end if;
  if p_credit_date > (now() at time zone 'America/Fortaleza')::date then
    raise exception 'Data do recebimento nao pode ser futura.' using errcode = '22023';
  end if;

  -- Serializa a confirmacao por fatura (bloqueio de linha ate o COMMIT).
  select * into v_invoice
    from public.business_invoices
   where id = p_invoice_id
   for update;

  if not found then
    raise exception 'Fatura inexistente.' using errcode = 'P0002';
  end if;

  if v_invoice.amount_cents <> v_amount then
    raise exception 'Valor da fatura diferente do valor integral esperado.' using errcode = '22023';
  end if;

  if v_invoice.status not in ('open', 'overdue') then
    raise exception 'Fatura em situacao que nao permite confirmacao.' using errcode = 'P0001';
  end if;

  -- Salvaguarda de duplicidade (o indice unico parcial da M06 e a ultima linha
  -- de defesa sob concorrencia).
  if exists (
    select 1 from public.invoice_payments
     where invoice_id = p_invoice_id and status = 'confirmed'
  ) then
    raise exception 'Pagamento ja confirmado para esta fatura.' using errcode = '23505';
  end if;

  v_notes := nullif(btrim(coalesce(p_notes, '')), '');
  v_payer := nullif(btrim(coalesce(p_payer_name, '')), '');
  v_txid  := nullif(btrim(coalesce(p_pix_txid, '')), '');

  insert into public.invoice_payments (
    invoice_id, business_id, amount_cents, method, payer_name,
    pix_txid, credit_date, confirmed_by, notes, status
  )
  values (
    v_invoice.id, v_invoice.business_id, v_amount, 'pix', v_payer,
    v_txid, p_credit_date, p_confirmed_by, v_notes, 'confirmed'
  )
  returning id, confirmed_at into v_payment_id, v_confirmed_at;

  update public.business_invoices
     set status = 'paid',
         paid_at = now(),
         updated_at = now()
   where id = v_invoice.id;

  insert into public.billing_audit_log (
    entity, entity_id, action, actor_id, before, after, reason
  )
  values (
    'payment',
    v_payment_id,
    'payment_confirm',
    p_confirmed_by,
    jsonb_build_object('invoice_status', v_invoice.status),
    jsonb_build_object(
      'invoice_id', v_invoice.id,
      'business_id', v_invoice.business_id,
      'amount_cents', v_amount,
      'credit_date', p_credit_date
    ),
    null
  );

  return jsonb_build_object(
    'payment_id', v_payment_id,
    'invoice_id', v_invoice.id,
    'business_id', v_invoice.business_id,
    'amount_cents', v_amount,
    'status', 'paid',
    'credit_date', p_credit_date,
    'confirmed_at', v_confirmed_at
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- Privilégios: execução apenas pela service_role (backend confiável).
-- ----------------------------------------------------------------------------
revoke all on function public.confirm_billing_payment(uuid, date, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.confirm_billing_payment(uuid, date, uuid, text, text, text)
  to service_role;

commit;

-- ============================================================================
-- FIM DA MIGRATION 07
-- ============================================================================
