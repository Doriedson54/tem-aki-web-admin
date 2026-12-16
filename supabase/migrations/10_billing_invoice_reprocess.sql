-- ============================================================================
-- M10 — Reprocessamento administrativo de mensalidades por competência
-- ----------------------------------------------------------------------------
-- Finalidade:
--   Permitir que um administrador SUBSTITUA, de forma segura e auditável, as
--   mensalidades de UMA competência cujo vencimento foi gravado segundo uma
--   regra comercial antiga (ex.: 126 mensalidades de 01/2027 com vencimento em
--   15/01/2027, geradas antes da Migration 09 que fixou o vencimento no dia 10).
--
--   `business_invoices.due_date` é um DATE GRAVADO na geração (não é derivado
--   das configurações na leitura). Alterar `billing_settings` NÃO corrige
--   faturas já existentes — daí a necessidade de uma operação explícita.
--
-- Por que esta migração é necessária:
--   O UNIQUE `business_invoices_business_competence_uq` (business_id, competence)
--   criado pela Migration 06 impede que coexistam, na mesma competência, uma
--   fatura ANTIGA cancelada e a NOVA fatura vigente da mesma empresa. Para
--   substituir sem exclusão física é preciso trocar essa restrição por um
--   índice único PARCIAL que só considera faturas "vivas" (status <> 'canceled').
--
-- Escopo (aditivo / estrutural mínimo):
--   * Remove APENAS o UNIQUE `business_invoices_business_competence_uq` e cria
--     o índice único parcial `business_invoices_business_competence_live_uq`
--     (business_id, competence) WHERE status <> 'canceled'.
--   * Mantém intacto `business_invoices_id_business_uq (id, business_id)` —
--     alvo da FK composta de `invoice_payments` (Migration 06).
--   * Cria a FUNÇÃO TRANSACIONAL `public.reprocess_billing_invoices(...)`.
--   * NÃO exclui fisicamente faturas nem pagamentos.
--   * NÃO cancela/substitui faturas pagas ou com pagamento confirmado.
--   * NÃO apaga/regrava auditoria (a trilha permanece append-only).
--   * NÃO altera dados existentes ao ser aplicada (a substituição ocorre apenas
--     quando o administrador executa a ação pela tela Financeiro).
--
-- Regras de segurança da função:
--   1. SECURITY DEFINER + search_path = pg_catalog; EXECUTE só para service_role.
--   2. Bloqueia (exceção P0001, sem alterar nada) se houver fatura em aberto/
--      vencida com pagamento confirmado (estado inconsistente).
--   3. Elegíveis: status em ('open','overdue'), SEM pagamento confirmado e com
--      `due_date` diferente do novo vencimento (garante IDEMPOTÊNCIA: repetir a
--      operação quando o vencimento já está correto não altera nada).
--   4. Cancelamento apenas LÓGICO (status = 'canceled'); nenhuma exclusão física.
--   5. Transação atômica: cancelar antigas + criar novas + auditar ocorrem em
--      uma única transação — falha em qualquer etapa reverte tudo.
--   6. `pg_advisory_xact_lock` por competência serializa cliques/requisições
--      simultâneas, evitando duplicidade sob concorrência.
--   7. Registra em `billing_audit_log` a operação, o administrador, a
--      competência, as quantidades afetadas e os vencimentos anterior e novo.
--
-- Idempotência da migração:
--   * `drop ... if exists` + `create ... if not exists` → reaplicar é no-op.
--   * `create or replace function` → reaplicar é no-op compatível.
--
-- Pré-requisitos: Migrations 06 e 09 aplicadas e validadas.
--
-- Reversão (manual, SOMENTE se necessário e sem faturas canceladas conflitantes):
--   drop function if exists public.reprocess_billing_invoices(text, date, integer, uuid, text);
--   drop index if exists public.business_invoices_business_competence_live_uq;
--   alter table public.business_invoices
--     add constraint business_invoices_business_competence_uq unique (business_id, competence);
--
-- IMPORTANTE: Esta migração é entregue apenas como ARQUIVO LOCAL para revisão e
-- aplicação manual autorizada. Nenhum acesso ao Supabase de produção é feito.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Troca do UNIQUE total pelo índice único PARCIAL (faturas vivas)
-- ----------------------------------------------------------------------------
-- Permite coexistir, na mesma (business_id, competence), no máximo UMA fatura
-- com status <> 'canceled' (a vigente), mantendo quantas canceladas o histórico
-- exigir — sem nenhuma exclusão física.
alter table public.business_invoices
  drop constraint if exists business_invoices_business_competence_uq;

create unique index if not exists business_invoices_business_competence_live_uq
  on public.business_invoices (business_id, competence)
  where status <> 'canceled';

comment on index public.business_invoices_business_competence_live_uq is
  'Garante no maximo UMA mensalidade vigente (status <> canceled) por empresa e competencia. Faturas canceladas (substituidas) permanecem no historico sem bloquear a nova cobranca.';

-- ----------------------------------------------------------------------------
-- 2. Função transacional de reprocessamento
-- ----------------------------------------------------------------------------
-- Parâmetros:
--   p_competence   — competência alvo (obrigatório; formato AAAA-MM)
--   p_due_date     — novo vencimento calculado pelas configurações vigentes
--   p_amount_cents — valor individual da mensalidade (deve ser 2000 = R$ 20,00)
--   p_actor_id     — administrador responsável (profiles.id; obrigatório)
--   p_reason       — observação/motivo (opcional)
--
-- Códigos de erro (mapeados no backend):
--   22023 — parâmetros inválidos (competência/vencimento/valor/administrador)
--   P0001 — reprocessamento bloqueado por situação que impede substituição segura
-- ----------------------------------------------------------------------------
create or replace function public.reprocess_billing_invoices(
  p_competence text,
  p_due_date date,
  p_amount_cents integer,
  p_actor_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_total      integer := 0;
  v_eligible   integer := 0;
  v_canceled   integer := 0;
  v_created    integer := 0;
  v_blocked    integer := 0;
  v_old_due    date;
  v_cancel_ids uuid[] := '{}';
  v_biz_ids    uuid[] := '{}';
begin
  if p_competence is null or p_competence !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Competencia invalida.' using errcode = '22023';
  end if;
  if p_actor_id is null then
    raise exception 'Administrador responsavel obrigatorio.' using errcode = '22023';
  end if;
  if p_due_date is null then
    raise exception 'Novo vencimento obrigatorio.' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents <> 2000 then
    raise exception 'Valor da mensalidade invalido (esperado 2000).' using errcode = '22023';
  end if;

  -- Serializa a operacao por competencia (impede cliques/requisicoes simultaneas).
  perform pg_advisory_xact_lock(
    hashtext('billing_invoice_reprocess'),
    hashtext(p_competence)
  );

  select count(*) into v_total
    from public.business_invoices
   where competence = p_competence;

  -- Bloqueio: fatura em aberto/vencida que ja possui pagamento confirmado.
  select count(*) into v_blocked
    from public.business_invoices bi
   where bi.competence = p_competence
     and bi.status in ('open', 'overdue')
     and exists (
       select 1 from public.invoice_payments ip
        where ip.invoice_id = bi.id and ip.status = 'confirmed'
     );

  if v_blocked > 0 then
    raise exception 'Reprocessamento bloqueado: % mensalidade(s) em aberto possuem pagamento confirmado (estado inconsistente). Nenhum registro foi alterado.', v_blocked
      using errcode = 'P0001';
  end if;

  -- Elegiveis: em aberto/vencidas, sem pagamento confirmado e com vencimento
  -- divergente do novo (garante idempotencia).
  select coalesce(array_agg(bi.id), '{}'),
         coalesce(array_agg(bi.business_id), '{}'),
         min(bi.due_date)
    into v_cancel_ids, v_biz_ids, v_old_due
    from public.business_invoices bi
   where bi.competence = p_competence
     and bi.status in ('open', 'overdue')
     and bi.due_date <> p_due_date
     and not exists (
       select 1 from public.invoice_payments ip
        where ip.invoice_id = bi.id and ip.status = 'confirmed'
     );

  v_eligible := coalesce(array_length(v_cancel_ids, 1), 0);

  if v_eligible > 0 then
    -- Cancelamento LOGICO das cobrancas antigas (nunca exclusao fisica).
    update public.business_invoices
       set status = 'canceled',
           updated_at = now()
     where id = any(v_cancel_ids);
    get diagnostics v_canceled = row_count;

    -- Novas cobrancas com o vencimento vigente (mesma competencia/empresa).
    insert into public.business_invoices (business_id, competence, amount_cents, due_date, status)
    select t.b_id, p_competence, p_amount_cents, p_due_date, 'open'
      from unnest(v_biz_ids) as t(b_id);
    get diagnostics v_created = row_count;
  end if;

  -- Auditoria da operacao (somente quando houve alteracao de estado).
  if v_canceled > 0 then
    insert into public.billing_audit_log (entity, entity_id, action, actor_id, before, after, reason)
    values (
      'invoice',
      null,
      'invoice_reprocess',
      p_actor_id,
      jsonb_build_object(
        'competence', p_competence,
        'count', v_canceled,
        'old_due_date', v_old_due
      ),
      jsonb_build_object(
        'competence', p_competence,
        'canceled', v_canceled,
        'created', v_created,
        'amount_cents', p_amount_cents,
        'old_due_date', v_old_due,
        'new_due_date', p_due_date,
        'total_amount_cents', v_created * p_amount_cents
      ),
      nullif(btrim(coalesce(p_reason, '')), '')
    );
  end if;

  return jsonb_build_object(
    'competence', p_competence,
    'total', v_total,
    'eligible', v_eligible,
    'canceled', v_canceled,
    'created', v_created,
    'blocked', v_blocked,
    'amount_cents', p_amount_cents,
    'old_due_date', v_old_due,
    'new_due_date', p_due_date,
    'total_amount_cents', v_created * p_amount_cents,
    'changes_required', v_canceled > 0
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Privilégios: execução apenas pela service_role (backend confiável).
-- ----------------------------------------------------------------------------
revoke all on function public.reprocess_billing_invoices(text, date, integer, uuid, text)
  from public, anon, authenticated;
grant execute on function public.reprocess_billing_invoices(text, date, integer, uuid, text)
  to service_role;

commit;

-- ============================================================================
-- FIM DA MIGRATION 10
-- ============================================================================
