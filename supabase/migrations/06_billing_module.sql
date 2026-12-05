-- ============================================================================
-- M6 — Módulo Financeiro: mensalidades por negócio
-- ----------------------------------------------------------------------------
-- Finalidade:
--   Criar a estrutura de banco de dados do Módulo Financeiro do Tem Aki no
--   Bairro (mensalidade de R$ 20,00 por negócio), conforme a especificação
--   técnica aprovada (ESPECIFICACAO_TECNICA_MODULO_FINANCEIRO.md — Fase 2.1).
--
-- Objetos criados:
--   1. public.billing_settings               (§4.1   — configuração singleton + Pix)
--   2. public.business_invoices              (§4.2   — faturas por negócio/competência)
--   3. public.invoice_payments               (§4.3   — confirmações integrais)
--   4. public.business_payment_links         (§4.4   — links privados, só hash)
--   5. public.business_payment_sessions      (§4.5   — sessões do link)
--   6. public.billing_audit_log              (§4.6   — trilha append-only)
--   7. public.billing_rate_limits            (§4.7.1 — rate limiting atômico)
--   8. Colunas billing_* em public.businesses (§4.7   — preservação do estado anterior)
--   9. Função/trigger de imutabilidade da auditoria (UPDATE/DELETE/TRUNCATE)
--  10. Função/trigger de proteção de pagamentos (DELETE bloqueado — histórico permanente)
--
-- Dependências (pré-requisitos):
--   * Migration 04_lifecycle_closure.sql APLICADA E VALIDADA:
--       businesses/profiles como tabelas comuns; colunas de ciclo de vida com
--       tipo/nulabilidade/default efetivos; constraint businesses_lifecycle_state_check
--       (definida E validada); índice businesses_lifecycle_state_idx (definido E
--       válido); profiles.status.
--     Sem a Migration 04, esta migração NÃO deve ser aplicada (ver bloco 0).
--   * Extensões já disponíveis: pgcrypto (gen_random_uuid).
--   * Estruturas-base: public.businesses(id uuid), public.profiles(id uuid).
--
-- Regras de segurança:
--   * RLS habilitada em TODAS as tabelas novas, SEM policies públicas.
--   * Privilégios de PUBLIC/anon/authenticated REVOGADOS explicitamente;
--     apenas service_role recebe DML (backend confiável).
--   * Nunca guardar credencial em claro: só hash de token/sessão; IP só como HMAC.
--   * FKs de histórico com ON DELETE RESTRICT: excluir negócio/perfil nunca
--     apaga faturas, pagamentos ou auditoria.
--   * Auditoria append-only: UPDATE/DELETE/TRUNCATE bloqueados.
--   * Nenhum pagamento pode ser excluído (confirmado OU estornado): o histórico
--     de pagamentos é permanente; correções são feitas por estorno, nunca por
--     exclusão física.
--   * Funções SECURITY DEFINER com search_path = pg_catalog (resolução segura).
--
-- Ordem esperada de aplicação:
--   1) Confirmar e validar a Migration 04 (bloco 0 abaixo).
--   2) Backup lógico (pg_dump do schema public) + snapshot.
--   3) Executar ESTA migração no SQL Editor do Supabase (rito manual).
--   4) Rodar as consultas de MIGRATION_06_PLANO_VALIDACAO.md.
--
-- Idempotência (execução repetida):
--   * Este script NÃO substitui objetos compatíveis sem necessidade.
--   * Tabelas/colunas/índices usam CREATE ... IF NOT EXISTS: só atuam quando o
--     objeto está AUSENTE; quando já existe, a guarda do bloco 1 comprova a
--     compatibilidade estrutural e o comando vira no-op.
--   * Funções e triggers são criados por blocos guardados (DO) que SÓ criam o
--     objeto quando ele está ausente; um objeto preexistente comprovadamente
--     compatível NÃO é recriado/substituído.
--   * Nenhum objeto desconhecido é removido ou corrigido automaticamente:
--     qualquer incompatibilidade (ou dúvida) interrompe a migração (blocos 0/1).
--
-- Transacionalidade:
--   O DDL do PostgreSQL é transacional. Este script é escrito para ser
--   executado como UMA unidade independente: abre com BEGIN e encerra com
--   COMMIT. O PostgreSQL NÃO possui transações aninhadas sem SAVEPOINT: este
--   BEGIN NÃO cria uma subtransação e NÃO pressupõe que o executor já esteja
--   dentro de uma transação. Se o ambiente abrir uma transação própria, o
--   comportamento exato (aviso, reuso ou erro) NÃO foi verificado nesta fase e
--   NÃO deve ser presumido.
--   PENDÊNCIA (antes da aplicação real): confirmar o comportamento do SQL
--   Editor do Supabase quanto ao gerenciamento de transação. Nenhum teste foi
--   executado no banco de produção.
--
-- ATENÇÃO:
--   NÃO APLICAR ESTA MIGRAÇÃO ANTES DE CONFIRMAR E VALIDAR A MIGRATION 04.
--   Os blocos 0 e 1 INTERROMPEM a aplicação (raise exception) se houver
--   dependência ausente/incompatível ou objeto preexistente incompatível.
--
-- Reversão: ver bloco comentado ao final (manual, somente se necessário).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0. Pré-verificação OBRIGATÓRIA — dependência da Migration 04 (§3.6)
--    Confere cada componente pela DEFINIÇÃO ESTRUTURAL EFETIVA (tipo,
--    nulabilidade, default efetivo, coluna proprietária, estado de validação).
--    Não usa apenas LIKE: combina colunas do catálogo (conkey/indkey) com o
--    texto da definição. Se qualquer componente faltar ou divergir, ABORTA.
--    Não cria, corrige, altera ou substitui nada da Migration 04.
-- ----------------------------------------------------------------------------
do $$
declare
  v_missing text := '';
begin
  -- businesses e profiles devem ser tabelas comuns (relkind = 'r')
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'businesses' and c.relkind = 'r'
  ) then
    v_missing := v_missing || ' businesses nao e tabela comum (relkind=r);';
  end if;

  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'profiles' and c.relkind = 'r'
  ) then
    v_missing := v_missing || ' profiles nao e tabela comum (relkind=r);';
  end if;

  -- businesses.lifecycle_state: text not null, default efetivo 'active'
  -- (default comparado pela EXPRESSÃO EFETIVA: preserva aspas, parênteses e o
  --  conteúdo do literal; remove APENAS o cast de tipo e os espaços. Não há
  --  normalização destrutiva. Como regexp_replace(NULL,...) é NULL e a
  --  comparação resulta NULL, a AUSÊNCIA de default (ou DEFAULT NULL) também
  --  reprova — o default precisa EXISTIR.)
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses'
      and column_name = 'lifecycle_state'
      and data_type = 'text' and is_nullable = 'NO'
      and regexp_replace(
            regexp_replace(column_default, '::[a-z_]+', '', 'g'),
            '\s+', '', 'g') = '''active'''
  ) then
    v_missing := v_missing || ' businesses.lifecycle_state(text not null default ''active'');';
  end if;

  -- businesses.lifecycle_updated_at: timestamptz
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses'
      and column_name = 'lifecycle_updated_at'
      and data_type = 'timestamp with time zone'
  ) then
    v_missing := v_missing || ' businesses.lifecycle_updated_at(timestamptz);';
  end if;

  -- businesses.lifecycle_reason: text
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses'
      and column_name = 'lifecycle_reason'
      and data_type = 'text'
  ) then
    v_missing := v_missing || ' businesses.lifecycle_reason(text);';
  end if;

  -- constraint businesses_lifecycle_state_check: CHECK, proprietária de businesses,
  -- VALIDADA, referenciando EXATAMENTE a coluna lifecycle_state, e cuja DEFINIÇÃO
  -- EFETIVA (canônica, deparsed por pg_get_constraintdef) equivale a
  -- lifecycle_state in ('active','suspended','deactivated','closed').
  -- Normalização CONSERVADORA: remove apenas casts de tipo e espaços; PRESERVA
  -- parênteses, aspas, operadores e agrupamentos lógicos (não há remoção
  -- indiscriminada de parênteses, que alteraria precedência/estrutura). A
  -- comparação é feita contra a forma canônica do PostgreSQL.
  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public' and rel.relname = 'businesses'
      and con.conname = 'businesses_lifecycle_state_check'
      and con.contype = 'c' and con.convalidated
      and con.conkey::int2[] = (
        select array_agg(a2.attnum::int2)
        from pg_attribute a2
        where a2.attrelid = con.conrelid and a2.attname = 'lifecycle_state'
      )
      and regexp_replace(
            regexp_replace(pg_get_constraintdef(con.oid), '::[a-z_]+', '', 'g'),
            '\s+', '', 'g')
          = 'CHECK((lifecycle_state=ANY(ARRAY[''active'',''suspended'',''deactivated'',''closed''])))'
  ) then
    v_missing := v_missing || ' constraint businesses_lifecycle_state_check (proprietaria/validacao/coluna/definicao);';
  end if;

  -- índice businesses_lifecycle_state_idx: pertence efetivamente a
  -- public.businesses; VÁLIDO, PRONTO, não único, não parcial, btree, uma única
  -- coluna-chave (lifecycle_state), sem colunas INCLUDE, opclass DEFAULT do tipo
  -- da coluna, collation default (ou inexistente) e sem opções de ordenação
  -- divergentes. Todas as propriedades estruturais do índice são comprovadas.
  if not exists (
    select 1
    from pg_index i
    join pg_class ic on ic.oid = i.indexrelid
    join pg_class tc on tc.oid = i.indrelid
    join pg_namespace icn on icn.oid = ic.relnamespace
    join pg_namespace tcn on tcn.oid = tc.relnamespace
    join pg_am am on am.oid = ic.relam
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
    join pg_opclass oc on oc.oid = i.indclass[0]
    join pg_am oam on oam.oid = oc.opcmethod
    where icn.nspname = 'public' and ic.relname = 'businesses_lifecycle_state_idx'
      and tcn.nspname = 'public' and tc.relname = 'businesses'
      and am.amname = 'btree'
      and i.indisvalid and i.indisready and not i.indisunique
      and i.indpred is null
      and a.attname = 'lifecycle_state'
      and i.indnkeyatts = 1 and i.indnatts = 1
      and array_length(i.indkey::int2[], 1) = 1
      and oam.amname = 'btree' and oc.opcdefault and oc.opcintype = a.atttypid
      and (i.indcollation[0] = 0
           or i.indcollation[0] = (select c.oid from pg_collation c
                                    where c.collname = 'default'
                                      and c.collnamespace = 'pg_catalog'::regnamespace))
      and not exists (select 1 from unnest(i.indoption::int2[]) o where o <> 0)
  ) then
    v_missing := v_missing || ' indice businesses_lifecycle_state_idx (definicao/validade/prontidao/estrutura);';
  end if;

  -- profiles.status: text not null, default efetivo 'active'
  -- (default comparado pela EXPRESSÃO EFETIVA — ver regra acima; o default
  --  precisa EXISTIR.)
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and column_name = 'status'
      and data_type = 'text' and is_nullable = 'NO'
      and regexp_replace(
            regexp_replace(column_default, '::[a-z_]+', '', 'g'),
            '\s+', '', 'g') = '''active'''
  ) then
    v_missing := v_missing || ' profiles.status(text not null default ''active'');';
  end if;

  if v_missing <> '' then
    raise exception
      'Migration 06 requer a Migration 04 aplicada e validada. Divergencias:%', v_missing
      using errcode = '55000';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. Guarda defensiva contra objetos preexistentes incompatíveis (§3.1–§3.5)
--    Compara a DEFINIÇÃO ESTRUTURAL EFETIVA e, se um objeto com nome-alvo
--    existir e NÃO puder ser comprovado compatível, ABORTA (55000). Nunca
--    remove nem substitui objetos desconhecidos.
--
--    Regras por tipo:
--      (b) tabelas preexistentes: TODA coluna obrigatória deve EXISTIR e ser
--          compatível; ausência OU divergência → aborta (CREATE TABLE IF NOT
--          EXISTS NÃO é validação estrutural). O default é comparado pela
--          EXPRESSÃO EFETIVA (preservando aspas/parênteses/literais), e a
--          ausência/DEFAULT NULL é distinguida de um default definido.
--      (d) constraints: proprietária (conrelid), schema, tipo, colunas de
--          origem/destino (com ordem), ON DELETE, ON UPDATE, MATCH, DEFERRABLE,
--          DEFERRED, convalidated e a DEFINIÇÃO EFETIVA dos CHECKs (deparsed
--          pelo PostgreSQL, com normalização conservadora que PRESERVA
--          parênteses/aspas/operadores); ausência de constraint obrigatória em
--          tabela preexistente → aborta (não pode ser adicionada por IF NOT
--          EXISTS).
--      (e) índices: schema + tabela proprietária (com namespace), método,
--          indnkeyatts/indnatts, colunas/ordem, unicidade, parcialidade,
--          predicado efetivo, indclass (opclass default), indcollation,
--          indoption, indisvalid e indisready. Índice ausente é permitido
--          (será criado); índice inválido/divergente → aborta.
--      (f) funções: schema public, 0 argumentos (sem sobrecargas), retorno
--          trigger, linguagem plpgsql, SECURITY DEFINER, proconfig exatamente
--          ['search_path=pg_catalog'] e CORPO EFETIVO compatível (comparado de
--          forma conservadora). Ausente é permitido; divergente → aborta.
--      (g) triggers: tabela proprietária, nome, função (schema+nome), tgtype,
--          tgenabled = 'O', tgqual IS NULL, tgargs vazio, sem associação a
--          constraint e sem tabelas de transição. Ausente é permitido;
--          divergente/desabilitado → aborta.
--      (h) triggers ADICIONAIS: NÃO pode existir trigger desconhecido nas
--          tabelas protegidas (billing_audit_log/invoice_payments) além dos
--          previstos. Objetos desconhecidos não são removidos → aborta.
-- ----------------------------------------------------------------------------
do $$
declare
  v_problems text := '';
  v_cols text;
  v_refcols text;
  v_def text;
  r record;
begin
  -- (a) Relação com nome alvo deve ser tabela comum (relkind = 'r').
  for r in
    select * from (values
      ('billing_settings'),('business_invoices'),('invoice_payments'),
      ('business_payment_links'),('business_payment_sessions'),
      ('billing_audit_log'),('billing_rate_limits')
    ) as t(tbl)
  loop
    if to_regclass('public.' || r.tbl) is not null and not exists (
      select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = r.tbl and c.relkind = 'r'
    ) then
      v_problems := v_problems || format(' %s nao e tabela comum (relkind != r);', r.tbl);
    end if;
  end loop;

  -- (b) Colunas de tabelas preexistentes: TODA coluna obrigatória deve EXISTIR
  --     e ser compatível (tipo + nulabilidade + default efetivo).
  for r in
    select * from (values
      ('billing_settings','id','uuid','NO','gen_random_uuid()'),
      ('billing_settings','singleton','boolean','NO','true'),
      ('billing_settings','pix_key_type','text','NO','''cnpj'''),
      ('billing_settings','pix_key','text','NO',null),
      ('billing_settings','pix_holder_name','text','NO',null),
      ('billing_settings','pix_holder_city','text','NO',null),
      ('billing_settings','amount_cents','integer','NO','2000'),
      ('billing_settings','due_day','smallint','NO','15'),
      ('billing_settings','tolerance_days','smallint','NO','5'),
      ('billing_settings','suspension_day','smallint','NO','21'),
      ('billing_settings','instructions','text','YES',null),
      ('billing_settings','updated_at','timestamp with time zone','NO','now()'),
      ('billing_settings','updated_by','uuid','YES',null),
      ('business_invoices','id','uuid','NO','gen_random_uuid()'),
      ('business_invoices','business_id','uuid','NO',null),
      ('business_invoices','competence','text','NO',null),
      ('business_invoices','amount_cents','integer','NO','2000'),
      ('business_invoices','due_date','date','NO',null),
      ('business_invoices','status','text','NO','''open'''),
      ('business_invoices','paid_at','timestamp with time zone','YES',null),
      ('business_invoices','created_at','timestamp with time zone','NO','now()'),
      ('business_invoices','updated_at','timestamp with time zone','NO','now()'),
      ('invoice_payments','id','uuid','NO','gen_random_uuid()'),
      ('invoice_payments','invoice_id','uuid','NO',null),
      ('invoice_payments','business_id','uuid','NO',null),
      ('invoice_payments','amount_cents','integer','NO',null),
      ('invoice_payments','method','text','NO','''pix'''),
      ('invoice_payments','payer_name','text','YES',null),
      ('invoice_payments','pix_txid','text','YES',null),
      ('invoice_payments','credit_date','date','YES',null),
      ('invoice_payments','confirmed_at','timestamp with time zone','NO','now()'),
      ('invoice_payments','confirmed_by','uuid','NO',null),
      ('invoice_payments','status','text','NO','''confirmed'''),
      ('invoice_payments','reversed_at','timestamp with time zone','YES',null),
      ('invoice_payments','reversed_by','uuid','YES',null),
      ('invoice_payments','notes','text','YES',null),
      ('invoice_payments','created_at','timestamp with time zone','NO','now()'),
      ('business_payment_links','id','uuid','NO','gen_random_uuid()'),
      ('business_payment_links','business_id','uuid','NO',null),
      ('business_payment_links','token_hash','text','NO',null),
      ('business_payment_links','label','text','YES',null),
      ('business_payment_links','created_by','uuid','YES',null),
      ('business_payment_links','expires_at','timestamp with time zone','YES',null),
      ('business_payment_links','revoked_at','timestamp with time zone','YES',null),
      ('business_payment_links','last_access_at','timestamp with time zone','YES',null),
      ('business_payment_links','created_at','timestamp with time zone','NO','now()'),
      ('business_payment_sessions','id','uuid','NO','gen_random_uuid()'),
      ('business_payment_sessions','link_id','uuid','NO',null),
      ('business_payment_sessions','business_id','uuid','NO',null),
      ('business_payment_sessions','session_hash','text','NO',null),
      ('business_payment_sessions','created_at','timestamp with time zone','NO','now()'),
      ('business_payment_sessions','last_seen_at','timestamp with time zone','NO','now()'),
      ('business_payment_sessions','abs_expires_at','timestamp with time zone','NO',null),
      ('business_payment_sessions','revoked_at','timestamp with time zone','YES',null),
      ('business_payment_sessions','ip_hash','text','YES',null),
      ('business_payment_sessions','ua_hash','text','YES',null),
      ('billing_audit_log','id','uuid','NO','gen_random_uuid()'),
      ('billing_audit_log','entity','text','NO',null),
      ('billing_audit_log','entity_id','uuid','YES',null),
      ('billing_audit_log','action','text','NO',null),
      ('billing_audit_log','actor_id','uuid','YES',null),
      ('billing_audit_log','before','jsonb','YES',null),
      ('billing_audit_log','after','jsonb','YES',null),
      ('billing_audit_log','reason','text','YES',null),
      ('billing_audit_log','created_at','timestamp with time zone','NO','now()'),
      ('billing_rate_limits','id','uuid','NO','gen_random_uuid()'),
      ('billing_rate_limits','key_hash','text','NO',null),
      ('billing_rate_limits','scope','text','NO',null),
      ('billing_rate_limits','attempts','integer','NO','0'),
      ('billing_rate_limits','window_started_at','timestamp with time zone','NO','now()'),
      ('billing_rate_limits','blocked_until','timestamp with time zone','YES',null),
      ('billing_rate_limits','updated_at','timestamp with time zone','NO','now()'),
      ('billing_rate_limits','expires_at','timestamp with time zone','NO',null)
    ) as c(tbl, col, tipo, nullable, def)
  loop
    if to_regclass('public.' || r.tbl) is not null then
      if not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = r.tbl and column_name = r.col
      ) then
        v_problems := v_problems || format(' coluna %s.%s AUSENTE;', r.tbl, r.col);
      elsif not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = r.tbl and column_name = r.col
          and data_type = r.tipo and is_nullable = r.nullable
          and (
            (r.def is null and column_default is null)
            or (
              r.def is not null and column_default is not null
              -- Default comparado pela EXPRESSÃO EFETIVA: preserva aspas,
              -- parênteses e o conteúdo do literal; remove APENAS o cast de tipo
              -- e os espaços. Não usa fragmento/LIKE nem normalização destrutiva.
              and regexp_replace(
                    regexp_replace(column_default, '::[a-z_]+', '', 'g'),
                    '\s+', '', 'g') = r.def
            )
          )
      ) then
        v_problems := v_problems || format(' coluna %s.%s incompativel;', r.tbl, r.col);
      end if;
    end if;
  end loop;

  -- (c) Colunas billing_* preexistentes em businesses: tipo + nulabilidade.
  --     Ausência é permitida (são adicionadas por ADD COLUMN IF NOT EXISTS).
  for r in
    select * from (values
      ('billing_suspended_at','timestamp with time zone','YES'),
      ('billing_suspension_reason','text','YES'),
      ('billing_prev_status','text','YES'),
      ('billing_prev_lifecycle_state','text','YES'),
      ('billing_prev_lifecycle_reason','text','YES')
    ) as c(col, tipo, nullable)
  loop
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'businesses' and column_name = r.col
    ) and not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'businesses' and column_name = r.col
        and data_type = r.tipo and is_nullable = r.nullable
    ) then
      v_problems := v_problems || format(' businesses.%s incompativel;', r.col);
    end if;
  end loop;

  -- (d) Constraints: proprietária (conrelid), schema (public), tipo, colunas de
  --     origem/destino (com ordem), ON DELETE, e — para FKs — ON UPDATE, MATCH,
  --     DEFERRABLE/DEFERRED e convalidated; CHECKs: comparados pela DEFINIÇÃO
  --     EFETIVA canônica (deparsed pelo pg_get_constraintdef) com normalização
  --     CONSERVADORA (remove apenas casts e espaços; PRESERVA parênteses, aspas,
  --     operadores e agrupamentos) E pelas colunas envolvidas — NÃO por
  --     fragmentos/LIKE. As expressões esperadas estão na forma canônica do
  --     PostgreSQL (ex.: `in (...)` deparseia como `= ANY (ARRAY[...])`).
  for r in
    select * from (values
      -- conname, tabela, tipo, on-delete, colunas origem, tabela destino, colunas destino, colunas CHECK (ordenadas), definicao CHECK canonica
      ('billing_settings_pkey','billing_settings','p',null,'id',null,null,null,null),
      ('billing_settings_singleton_uq','billing_settings','u',null,'singleton',null,null,null,null),
      ('billing_settings_singleton_check','billing_settings','c',null,null,null,null,'singleton','CHECK(singleton)'),
      ('billing_settings_amount_check','billing_settings','c',null,null,null,null,'amount_cents','CHECK((amount_cents=2000))'),
      ('billing_settings_pix_key_type_check','billing_settings','c',null,null,null,null,'pix_key_type','CHECK((pix_key_type=ANY(ARRAY[''cpf'',''cnpj'',''email'',''phone'',''random''])))'),
      ('billing_settings_due_day_check','billing_settings','c',null,null,null,null,'due_day','CHECK((due_day=15))'),
      ('billing_settings_tolerance_days_check','billing_settings','c',null,null,null,null,'tolerance_days','CHECK((tolerance_days=5))'),
      ('billing_settings_suspension_day_check','billing_settings','c',null,null,null,null,'suspension_day','CHECK((suspension_day=21))'),
      ('billing_settings_updated_by_fkey','billing_settings','f','n','updated_by','profiles','id',null,null),
      ('business_invoices_pkey','business_invoices','p',null,'id',null,null,null,null),
      ('business_invoices_business_competence_uq','business_invoices','u',null,'business_id,competence',null,null,null,null),
      ('business_invoices_id_business_uq','business_invoices','u',null,'id,business_id',null,null,null,null),
      ('business_invoices_amount_check','business_invoices','c',null,null,null,null,'amount_cents','CHECK((amount_cents=2000))'),
      ('business_invoices_status_check','business_invoices','c',null,null,null,null,'status','CHECK((status=ANY(ARRAY[''open'',''paid'',''overdue'',''exempt'',''canceled''])))'),
      ('business_invoices_competence_check','business_invoices','c',null,null,null,null,'competence','CHECK((competence~''^\d{4}-(0[1-9]|1[0-2])$''))'),
      ('business_invoices_business_fkey','business_invoices','f','r','business_id','businesses','id',null,null),
      ('invoice_payments_pkey','invoice_payments','p',null,'id',null,null,null,null),
      ('invoice_payments_amount_check','invoice_payments','c',null,null,null,null,'amount_cents','CHECK((amount_cents=2000))'),
      ('invoice_payments_status_check','invoice_payments','c',null,null,null,null,'status','CHECK((status=ANY(ARRAY[''confirmed'',''reversed''])))'),
      ('invoice_payments_reversal_check','invoice_payments','c',null,null,null,null,'reversed_at,reversed_by,status','CHECK((((status=''confirmed'')AND(reversed_atISNULL)AND(reversed_byISNULL))OR((status=''reversed'')AND(reversed_atISNOTNULL)AND(reversed_byISNOTNULL))))'),
      ('invoice_payments_invoice_business_fkey','invoice_payments','f','r','invoice_id,business_id','business_invoices','id,business_id',null,null),
      ('invoice_payments_business_fkey','invoice_payments','f','r','business_id','businesses','id',null,null),
      ('invoice_payments_confirmed_by_fkey','invoice_payments','f','r','confirmed_by','profiles','id',null,null),
      ('invoice_payments_reversed_by_fkey','invoice_payments','f','r','reversed_by','profiles','id',null,null),
      ('business_payment_links_pkey','business_payment_links','p',null,'id',null,null,null,null),
      ('business_payment_links_token_hash_uq','business_payment_links','u',null,'token_hash',null,null,null,null),
      ('business_payment_links_id_business_uq','business_payment_links','u',null,'id,business_id',null,null,null,null),
      ('business_payment_links_business_fkey','business_payment_links','f','r','business_id','businesses','id',null,null),
      ('business_payment_links_created_by_fkey','business_payment_links','f','n','created_by','profiles','id',null,null),
      ('business_payment_sessions_pkey','business_payment_sessions','p',null,'id',null,null,null,null),
      ('business_payment_sessions_session_hash_uq','business_payment_sessions','u',null,'session_hash',null,null,null,null),
      ('business_payment_sessions_link_business_fkey','business_payment_sessions','f','c','link_id,business_id','business_payment_links','id,business_id',null,null),
      ('business_payment_sessions_business_fkey','business_payment_sessions','f','r','business_id','businesses','id',null,null),
      ('billing_audit_log_pkey','billing_audit_log','p',null,'id',null,null,null,null),
      ('billing_audit_log_entity_check','billing_audit_log','c',null,null,null,null,'entity','CHECK((entity=ANY(ARRAY[''invoice'',''payment'',''link'',''session'',''settings'',''business''])))'),
      ('billing_audit_log_actor_fkey','billing_audit_log','f','r','actor_id','profiles','id',null,null),
      ('billing_rate_limits_pkey','billing_rate_limits','p',null,'id',null,null,null,null),
      ('billing_rate_limits_key_scope_uq','billing_rate_limits','u',null,'key_hash,scope',null,null,null,null),
      ('billing_rate_limits_attempts_check','billing_rate_limits','c',null,null,null,null,'attempts','CHECK((attempts>=0))')
    ) as c(conname, tbl, contype, confdel, src_cols, ref_tbl, ref_cols, check_cols, check_norm)
  loop
    -- Constraint com este nome existe em algum lugar de public?
    if not exists (
      select 1 from pg_constraint con join pg_namespace n on n.oid = con.connamespace
      where n.nspname = 'public' and con.conname = r.conname
    ) then
      -- Ausente: só é problema se a tabela proprietária já existir (não pode ser
      -- adicionada por CREATE TABLE IF NOT EXISTS).
      if to_regclass('public.' || r.tbl) is not null then
        v_problems := v_problems || format(' constraint %s AUSENTE em %s;', r.conname, r.tbl);
      end if;
      continue;
    end if;

    -- Existe: proprietária, schema, tipo, validação (CHECK e FK), ON DELETE e,
    -- para FKs, as demais ações/atributos efetivos (ON UPDATE, MATCH,
    -- DEFERRABLE/DEFERRED). ON UPDATE/MATCH usam os defaults do PostgreSQL; se
    -- a FK preexistente tiver comportamento diferente, ABORTA.
    if not exists (
      select 1 from pg_constraint con join pg_namespace n on n.oid = con.connamespace
      where n.nspname = 'public' and con.conname = r.conname
        and con.conrelid = to_regclass('public.' || r.tbl)
        and con.contype::text = r.contype
        and (r.contype not in ('c','f') or con.convalidated)
        and (r.contype <> 'f' or (
              con.confdeltype::text = r.confdel        -- ON DELETE (individual)
              and con.confupdtype::text = 'a'          -- ON UPDATE NO ACTION (default)
              and con.confmatchtype::text = 's'        -- MATCH SIMPLE (default)
              and not con.condeferrable
              and not con.condeferred
            ))
    ) then
      v_problems := v_problems || format(' constraint %s incompativel (proprietaria/tipo/validacao/on-delete/on-update/match/deferrable);', r.conname);
      continue;
    end if;

    -- FKs: schema (origem e destino), colunas de origem/destino (com ordem).
    -- Para a FK COMPOSTA de sessões (link_id,business_id) -> (id,business_id),
    -- a comparação ordenada de colunas de origem E destino comprova que uma
    -- sessão NÃO pode apontar para um link pertencente a outro negócio.
    if r.contype = 'f' then
      select string_agg(a.attname, ',' order by k.ord) into v_cols
      from pg_constraint con
      cross join lateral unnest(con.conkey::int2[]) with ordinality as k(attnum, ord)
      join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
      join pg_namespace n on n.oid = con.connamespace
      where n.nspname = 'public' and con.conname = r.conname;

      select string_agg(a.attname, ',' order by k.ord) into v_refcols
      from pg_constraint con
      cross join lateral unnest(con.confkey::int2[]) with ordinality as k(attnum, ord)
      join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.attnum
      join pg_namespace n on n.oid = con.connamespace
      where n.nspname = 'public' and con.conname = r.conname;

      if v_cols is distinct from r.src_cols
         or v_refcols is distinct from r.ref_cols
         or (select con.confrelid from pg_constraint con join pg_namespace n on n.oid = con.connamespace
             where n.nspname = 'public' and con.conname = r.conname) is distinct from to_regclass('public.' || r.ref_tbl)
      then
        v_problems := v_problems || format(' constraint %s incompativel (schema/colunas FK/origem/destino);', r.conname);
        continue;
      end if;
    end if;

    -- PK/UNIQUE: colunas (ordem importa).
    if r.contype in ('p', 'u') then
      select string_agg(a.attname, ',' order by k.ord) into v_cols
      from pg_constraint con
      cross join lateral unnest(con.conkey::int2[]) with ordinality as k(attnum, ord)
      join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
      join pg_namespace n on n.oid = con.connamespace
      where n.nspname = 'public' and con.conname = r.conname;

      if v_cols is distinct from r.src_cols then
        v_problems := v_problems || format(' constraint %s incompativel (colunas);', r.conname);
        continue;
      end if;
    end if;

    -- CHECK: definição efetiva canônica (deparsed pelo PostgreSQL) E colunas
    -- envolvidas. Normalização CONSERVADORA: remove apenas casts de tipo e
    -- espaços e PRESERVA parênteses, aspas, operadores e agrupamentos lógicos
    -- (a remoção indiscriminada de parênteses alteraria precedência/semântica,
    -- ex.: o regex '^\d{4}-(0[1-9]|1[0-2])$'). Compara-se contra a forma
    -- canônica esperada; qualquer divergência de conteúdo reprova a constraint.
    if r.contype = 'c' then
      select string_agg(a.attname, ',' order by a.attname) into v_cols
      from pg_constraint con
      cross join lateral unnest(con.conkey::int2[]) as k(attnum)
      join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
      join pg_namespace n on n.oid = con.connamespace
      where n.nspname = 'public' and con.conname = r.conname;

      select regexp_replace(
               regexp_replace(pg_get_constraintdef(con.oid), '::[a-z_]+', '', 'g'),
               '\s+', '', 'g')
        into v_def
      from pg_constraint con join pg_namespace n on n.oid = con.connamespace
      where n.nspname = 'public' and con.conname = r.conname;

      if v_cols is distinct from r.check_cols or v_def is distinct from r.check_norm then
        v_problems := v_problems || format(' constraint %s definicao divergente (colunas/expressao);', r.conname);
        continue;
      end if;
    end if;
  end loop;

  -- (e) Índices: schema + tabela proprietária (com namespace), método de acesso
  --     (btree), indnkeyatts/indnatts, colunas-chave/ordem, unicidade,
  --     parcialidade, predicado efetivo (canônico, SEM normalização destrutiva),
  --     opclass DEFAULT (indclass), collation default/ausente (indcollation),
  --     opções de ordenação (indoption), indisvalid e indisready.
  --     Índice ausente é permitido (será criado).
  for r in
    select * from (values
      -- idx, tabela, unico, colunas, parcial, predicado canonico (expressao efetiva)
      ('business_invoices_competence_idx','business_invoices',false,'competence',false,null),
      ('business_invoices_status_idx','business_invoices',false,'status',false,null),
      ('business_invoices_due_date_idx','business_invoices',false,'due_date',false,null),
      ('invoice_payments_confirmed_uq','invoice_payments',true,'invoice_id',true,'(status=''confirmed'')'),
      ('invoice_payments_invoice_idx','invoice_payments',false,'invoice_id',false,null),
      ('invoice_payments_business_idx','invoice_payments',false,'business_id',false,null),
      ('invoice_payments_confirmed_at_idx','invoice_payments',false,'confirmed_at',false,null),
      ('business_payment_links_business_idx','business_payment_links',false,'business_id',false,null),
      ('business_payment_links_expires_at_idx','business_payment_links',false,'expires_at',false,null),
      ('business_payment_sessions_link_idx','business_payment_sessions',false,'link_id',false,null),
      ('business_payment_sessions_abs_expires_idx','business_payment_sessions',false,'abs_expires_at',false,null),
      ('billing_audit_log_entity_idx','billing_audit_log',false,'entity,entity_id',false,null),
      ('billing_audit_log_created_at_idx','billing_audit_log',false,'created_at',false,null),
      ('billing_audit_log_action_idx','billing_audit_log',false,'action',false,null),
      ('billing_rate_limits_expires_at_idx','billing_rate_limits',false,'expires_at',false,null),
      ('businesses_billing_suspended_at_idx','businesses',false,'billing_suspended_at',true,'(billing_suspended_atISNOTNULL)')
    ) as i(idx, tbl, uniq, cols, part, pred_norm)
  loop
    if to_regclass('public.' || r.idx) is not null then
      select string_agg(a.attname, ',' order by k.ord) into v_cols
      from pg_index i
      join pg_class ic on ic.oid = i.indexrelid
      join pg_namespace n on n.oid = ic.relnamespace
      cross join lateral unnest(i.indkey::int2[]) with ordinality as k(attnum, ord)
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
      where n.nspname = 'public' and ic.relname = r.idx;

      if not exists (
        select 1 from pg_index i
        join pg_class ic on ic.oid = i.indexrelid
        join pg_class tc on tc.oid = i.indrelid
        join pg_namespace icn on icn.oid = ic.relnamespace
        join pg_namespace tcn on tcn.oid = tc.relnamespace
        join pg_am am on am.oid = ic.relam
        where icn.nspname = 'public' and ic.relname = r.idx
          and tcn.nspname = 'public' and tc.relname = r.tbl
          and am.amname = 'btree'
          and i.indnkeyatts = array_length(string_to_array(r.cols, ','), 1)
          and i.indnatts = i.indnkeyatts
          and i.indisunique = r.uniq
          and (i.indpred is not null) = r.part
          and i.indisvalid and i.indisready
          -- indclass: a opclass de cada coluna-chave é a DEFAULT do tipo da
          -- coluna, sob btree (tamanho do conjunto comprovado = nº de chaves).
          and (select count(*) from generate_series(0, i.indnkeyatts - 1) g
                 join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[g]
                 join pg_opclass oc on oc.oid = i.indclass[g]
                 join pg_am oam on oam.oid = oc.opcmethod
               where oam.amname = 'btree' and oc.opcdefault and oc.opcintype = a.atttypid)
              = i.indnkeyatts
          -- indcollation: 0 (tipo não colacionável) ou a collation default.
          and not exists (
                select 1 from generate_series(0, i.indnatts - 1) g
                where i.indcollation[g] <> 0
                  and i.indcollation[g] <> (select c.oid from pg_collation c
                                             where c.collname = 'default'
                                               and c.collnamespace = 'pg_catalog'::regnamespace))
          -- indoption: sem opções divergentes de ordenação (ASC/NULLS LAST).
          and not exists (
                select 1 from generate_series(0, i.indnatts - 1) g
                where i.indoption[g] <> 0)
          and (r.pred_norm is null
               or regexp_replace(
                    regexp_replace(pg_get_expr(i.indpred, i.indrelid), '::[a-z_]+', '', 'g'),
                    '\s+', '', 'g') = r.pred_norm)
      ) or v_cols is distinct from r.cols then
        v_problems := v_problems || format(' indice %s incompativel;', r.idx);
      end if;
    end if;
  end loop;

  -- (f) Funções: schema public, SEM sobrecarga, sem argumentos, retorno trigger,
  --     linguagem plpgsql, SECURITY DEFINER, search_path EXATAMENTE pg_catalog
  --     (proconfig igual a um único item) e CORPO EFETIVO compatível.
  --     Exige-se exatamente UMA assinatura: sobrecargas/ambiguidades abortam.
  --     O corpo é comparado de forma CONSERVADORA: remove apenas espaços,
  --     preservando literais, comandos e operadores. Ausência é permitida.
  for r in
    select * from (values
      ('prevent_billing_audit_mutation',
       'begin raise exception ''public.billing_audit_log e append-only: UPDATE/DELETE/TRUNCATE nao permitidos.'' using errcode = ''42501''; end;'),
      ('prevent_invoice_payment_delete',
       'begin raise exception ''public.invoice_payments: registros nao podem ser excluidos (historico permanente; use estorno).'' using errcode = ''42501''; end;')
    ) as f(proname, body_raw)
  loop
    if exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = r.proname
    ) and (
      (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = r.proname) <> 1
      or not exists (
        select 1 from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        join pg_language l on l.oid = p.prolang
        where n.nspname = 'public' and p.proname = r.proname
          and p.pronargs = 0 and p.prorettype = 'trigger'::regtype and p.prosecdef
          and l.lanname = 'plpgsql'
          and p.proconfig = array['search_path=pg_catalog']::text[]
          and regexp_replace(p.prosrc, '\s+', '', 'g')
              = regexp_replace(r.body_raw, '\s+', '', 'g')
      )
    ) then
      v_problems := v_problems || format(' funcao %s() incompativel (sobrecarga/assinatura/retorno/linguagem/security/search_path/corpo);', r.proname);
    end if;
  end loop;

  -- (g) Triggers previstos: proprietária, nome, função associada (schema+nome),
  --     tgtype e habilitado (tgenabled = 'O'); SEM qualificação (tgqual NULL),
  --     SEM argumentos (tgargs vazio), SEM vínculo a constraint (tgconstraint=0)
  --     e SEM tabelas de transição (tgoldtable/tgnewtable NULL).
  --     Ausência é permitida (será criado).
  --     tgtype: BEFORE=2, ROW=1, INSERT=4, DELETE=8, UPDATE=16, TRUNCATE=32.
  for r in
    select * from (values
      ('billing_audit_log','prevent_billing_audit_mutation','prevent_billing_audit_mutation',27),
      ('billing_audit_log','prevent_billing_audit_truncate','prevent_billing_audit_mutation',34),
      ('invoice_payments','prevent_invoice_payment_delete','prevent_invoice_payment_delete',11)
    ) as t(tbl, trg, fn, tgtype)
  loop
    if exists (
      select 1 from pg_trigger t2 where not t2.tgisinternal and t2.tgname = r.trg
    ) and not exists (
      select 1 from pg_trigger t2
      join pg_proc p on p.oid = t2.tgfoid
      join pg_namespace n on n.oid = p.pronamespace
      where not t2.tgisinternal and t2.tgname = r.trg
        and t2.tgrelid = to_regclass('public.' || r.tbl)
        and n.nspname = 'public' and p.proname = r.fn
        and t2.tgtype = r.tgtype and t2.tgenabled = 'O'
        and t2.tgqual is null
        and octet_length(t2.tgargs) = 0
        and t2.tgconstraint = 0::oid
        and t2.tgoldtable is null and t2.tgnewtable is null
    ) then
      v_problems := v_problems || format(' trigger %s incompativel (tabela/funcao/tipo/habilitacao/qualificacao/args/constraint/transicao);', r.trg);
    end if;
  end loop;

  -- (h) Triggers ADICIONAIS (desconhecidos) nas tabelas protegidas: nenhum é
  --     permitido além dos previstos. Objetos desconhecidos NÃO são removidos:
  --     qualquer trigger extra aborta a migração para revisão manual.
  for r in
    select * from (values
      ('billing_audit_log','prevent_billing_audit_mutation,prevent_billing_audit_truncate'),
      ('invoice_payments','prevent_invoice_payment_delete')
    ) as t(tbl, allowed)
  loop
    if to_regclass('public.' || r.tbl) is not null and exists (
      select 1 from pg_trigger t2
      where t2.tgrelid = to_regclass('public.' || r.tbl)
        and not t2.tgisinternal
        and t2.tgname <> all (string_to_array(r.allowed, ','))
    ) then
      v_problems := v_problems || format(' trigger ADICIONAL desconhecido em %s;', r.tbl);
    end if;
  end loop;

  if v_problems <> '' then
    raise exception
      'Migration 06: conflito com objetos preexistentes. Revise antes de aplicar.%', v_problems
      using errcode = '55000';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- §4.1 billing_settings — configuração financeira (linha única).
-- Parâmetros comerciais FIXOS aprovados: R$ 20,00; vencimento dia 15;
-- tolerância 5 dias (até o dia 20 inclusive); suspensão dia 21.
-- ----------------------------------------------------------------------------
create table if not exists public.billing_settings (
  id uuid not null default gen_random_uuid(),
  singleton boolean not null default true,
  pix_key_type text not null default 'cnpj',
  pix_key text not null,
  pix_holder_name text not null,
  pix_holder_city text not null,
  amount_cents integer not null default 2000,
  due_day smallint not null default 15,
  tolerance_days smallint not null default 5,
  suspension_day smallint not null default 21,
  instructions text,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint billing_settings_pkey primary key (id),
  constraint billing_settings_singleton_uq unique (singleton),
  constraint billing_settings_singleton_check check (singleton),
  constraint billing_settings_amount_check check (amount_cents = 2000),
  constraint billing_settings_pix_key_type_check
    check (pix_key_type in ('cpf', 'cnpj', 'email', 'phone', 'random')),
  -- Regra comercial aprovada: sem flexibilidade no lançamento (§3.5).
  constraint billing_settings_due_day_check check (due_day = 15),
  constraint billing_settings_tolerance_days_check check (tolerance_days = 5),
  constraint billing_settings_suspension_day_check check (suspension_day = 21),
  constraint billing_settings_updated_by_fkey
    foreign key (updated_by) references public.profiles (id) on delete set null
);

comment on table public.billing_settings is
  'Configuracao do modulo financeiro (linha unica). Contem a chave Pix (BR Code). Acesso apenas backend/service_role.';

alter table public.billing_settings enable row level security;
-- Sem políticas: apenas a service_role (backend) acessa. Chave Pix NUNCA pública.

-- ----------------------------------------------------------------------------
-- §4.2 business_invoices — mensalidade por negócio e competência
-- ----------------------------------------------------------------------------
create table if not exists public.business_invoices (
  id uuid not null default gen_random_uuid(),
  business_id uuid not null,
  competence text not null,
  amount_cents integer not null default 2000,
  due_date date not null,
  status text not null default 'open',
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint business_invoices_pkey primary key (id),
  constraint business_invoices_business_competence_uq unique (business_id, competence),
  -- Suporta a FK composta de invoice_payments (§3.4) — alvo do UNIQUE.
  constraint business_invoices_id_business_uq unique (id, business_id),
  constraint business_invoices_amount_check check (amount_cents = 2000),
  constraint business_invoices_status_check
    check (status in ('open', 'paid', 'overdue', 'exempt', 'canceled')),
  -- Competência no formato YYYY-MM, mês válido 01..12 (§3.9).
  constraint business_invoices_competence_check check (competence ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  constraint business_invoices_business_fkey
    foreign key (business_id) references public.businesses (id) on delete restrict
);

create index if not exists business_invoices_competence_idx
  on public.business_invoices (competence);
create index if not exists business_invoices_status_idx
  on public.business_invoices (status);
create index if not exists business_invoices_due_date_idx
  on public.business_invoices (due_date);

comment on column public.business_invoices.due_date is
  'Vencimento como DATE (sem horario artificial) — §3.5. Dia 15; tolerancia ate o dia 20; suspensao a partir do 21 (America/Fortaleza).';

alter table public.business_invoices enable row level security;
-- Sem políticas: apenas a service_role (backend) acessa.

-- ----------------------------------------------------------------------------
-- §4.3 invoice_payments — confirmações integrais (quitação única)
-- ----------------------------------------------------------------------------
create table if not exists public.invoice_payments (
  id uuid not null default gen_random_uuid(),
  invoice_id uuid not null,
  business_id uuid not null,
  amount_cents integer not null,
  method text not null default 'pix',
  payer_name text,
  pix_txid text,
  credit_date date,
  -- Horario gerado pelo SERVIDOR (default now()). O backend NAO deve aceitar
  -- horario arbitrário enviado pelo cliente (§3.7).
  confirmed_at timestamptz not null default now(),
  confirmed_by uuid not null,
  status text not null default 'confirmed',
  reversed_at timestamptz,
  reversed_by uuid,
  notes text,
  created_at timestamptz not null default now(),
  constraint invoice_payments_pkey primary key (id),
  -- Quitação INTEGRAL: valor fixo = 2000. Impede pagamento divergente (§3.5).
  constraint invoice_payments_amount_check check (amount_cents = 2000),
  constraint invoice_payments_status_check check (status in ('confirmed', 'reversed')),
  -- Consistência de estorno (§3.6): confirmed sem estorno; reversed com estorno completo.
  constraint invoice_payments_reversal_check check (
    (status = 'confirmed' and reversed_at is null and reversed_by is null)
    or
    (status = 'reversed' and reversed_at is not null and reversed_by is not null)
  ),
  -- FK composta: impede registrar pagamento cujo business_id difira do da fatura (§3.4).
  constraint invoice_payments_invoice_business_fkey
    foreign key (invoice_id, business_id)
    references public.business_invoices (id, business_id) on delete restrict,
  constraint invoice_payments_business_fkey
    foreign key (business_id) references public.businesses (id) on delete restrict,
  constraint invoice_payments_confirmed_by_fkey
    foreign key (confirmed_by) references public.profiles (id) on delete restrict,
  -- RESTRICT: preserva a identificação do responsável pelo estorno (§3.2).
  constraint invoice_payments_reversed_by_fkey
    foreign key (reversed_by) references public.profiles (id) on delete restrict
);

-- 1 quitação vigente por fatura; permite estorno + nova confirmação (§4.3/§4.9).
create unique index if not exists invoice_payments_confirmed_uq
  on public.invoice_payments (invoice_id)
  where status = 'confirmed';

create index if not exists invoice_payments_invoice_idx
  on public.invoice_payments (invoice_id);
create index if not exists invoice_payments_business_idx
  on public.invoice_payments (business_id);
create index if not exists invoice_payments_confirmed_at_idx
  on public.invoice_payments (confirmed_at);

comment on column public.invoice_payments.credit_date is
  'Data efetiva do credito bancario (opcional), separada de confirmed_at (§3.5).';
comment on column public.invoice_payments.amount_cents is
  'Quitacao integral: valor fixo 2000. Divergencias NAO sao tratadas como quitacao valida (§3.5).';

alter table public.invoice_payments enable row level security;
-- Sem políticas: apenas a service_role (backend) acessa.

-- Proteção do histórico de pagamentos: nenhum registro pode ser excluído,
-- seja 'confirmed' ou 'reversed' (§3.1). Correções ocorrem por estorno, nunca
-- por exclusão física.
-- A função e o trigger são criados por blocos guardados: só são criados quando
-- AUSENTES. Se já existirem, o bloco 1 já comprovou a compatibilidade e nada é
-- substituído (sem CREATE OR REPLACE / DROP desnecessários).
do $guard_payment_fn$
begin
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'prevent_invoice_payment_delete' and p.pronargs = 0
  ) then
    execute $ddl$
      create function public.prevent_invoice_payment_delete()
      returns trigger
      language plpgsql
      security definer
      set search_path = pg_catalog
      as $fn$
      begin
        raise exception 'public.invoice_payments: registros nao podem ser excluidos (historico permanente; use estorno).'
          using errcode = '42501';
      end;
      $fn$;
    $ddl$;
  end if;
end $guard_payment_fn$;

revoke all on function public.prevent_invoice_payment_delete() from public, anon, authenticated;

do $guard_payment_trg$
begin
  if not exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'public.invoice_payments'::regclass
      and not t.tgisinternal and t.tgname = 'prevent_invoice_payment_delete'
  ) then
    execute $ddl$
      create trigger prevent_invoice_payment_delete
        before delete on public.invoice_payments
        for each row
        execute function public.prevent_invoice_payment_delete();
    $ddl$;
  end if;
end $guard_payment_trg$;

-- ----------------------------------------------------------------------------
-- §4.4 business_payment_links — links privados (apenas hash)
-- ----------------------------------------------------------------------------
create table if not exists public.business_payment_links (
  id uuid not null default gen_random_uuid(),
  business_id uuid not null,
  token_hash text not null,
  label text,
  created_by uuid,
  expires_at timestamptz,
  revoked_at timestamptz,
  last_access_at timestamptz,
  created_at timestamptz not null default now(),
  constraint business_payment_links_pkey primary key (id),
  constraint business_payment_links_token_hash_uq unique (token_hash),
  -- Alvo da FK composta de business_payment_sessions (§3.3).
  constraint business_payment_links_id_business_uq unique (id, business_id),
  constraint business_payment_links_business_fkey
    foreign key (business_id) references public.businesses (id) on delete restrict,
  constraint business_payment_links_created_by_fkey
    foreign key (created_by) references public.profiles (id) on delete set null
);

create index if not exists business_payment_links_business_idx
  on public.business_payment_links (business_id);
create index if not exists business_payment_links_expires_at_idx
  on public.business_payment_links (expires_at);

comment on column public.business_payment_links.token_hash is
  'Somente o hash SHA-256 do token. O token em claro nunca e armazenado (§4.4/§9.1).';

alter table public.business_payment_links enable row level security;
-- Sem políticas: apenas a service_role (backend) acessa. token_hash é sensível.

-- ----------------------------------------------------------------------------
-- §4.5 business_payment_sessions — sessões do link
-- ----------------------------------------------------------------------------
create table if not exists public.business_payment_sessions (
  id uuid not null default gen_random_uuid(),
  link_id uuid not null,
  business_id uuid not null,
  session_hash text not null,
  created_at timestamptz not null default now(),
  -- Inatividade de 30 min é calculada pelo BACKEND a partir deste campo (§3.10).
  last_seen_at timestamptz not null default now(),
  -- Expiração absoluta de 30 dias (§3.10).
  abs_expires_at timestamptz not null,
  revoked_at timestamptz,
  ip_hash text,
  ua_hash text,
  constraint business_payment_sessions_pkey primary key (id),
  constraint business_payment_sessions_session_hash_uq unique (session_hash),
  -- FK COMPOSTA: impede sessão apontar para link de OUTRO negócio (§3.3).
  -- Excluir o link remove suas sessões; NÃO afeta fatura/pagamento.
  constraint business_payment_sessions_link_business_fkey
    foreign key (link_id, business_id)
    references public.business_payment_links (id, business_id) on delete cascade,
  -- Preserva a FK direta para businesses com ON DELETE RESTRICT.
  constraint business_payment_sessions_business_fkey
    foreign key (business_id) references public.businesses (id) on delete restrict
);

create index if not exists business_payment_sessions_link_idx
  on public.business_payment_sessions (link_id);
create index if not exists business_payment_sessions_abs_expires_idx
  on public.business_payment_sessions (abs_expires_at);

comment on column public.business_payment_sessions.session_hash is
  'Hash SHA-256 da credencial de sessao. Nunca armazenar a credencial em claro (§4.5).';
comment on column public.business_payment_sessions.ip_hash is
  'HMAC do IP (nunca o IP bruto) — §4.5/§13.6.';
comment on column public.business_payment_sessions.last_seen_at is
  'Base para a expiracao por INATIVIDADE de 30 min, calculada pelo backend (§3.10).';
comment on column public.business_payment_sessions.abs_expires_at is
  'Expiracao ABSOLUTA de 30 dias desde a criacao (§3.10).';

alter table public.business_payment_sessions enable row level security;
-- Sem políticas: apenas a service_role (backend) acessa. session_hash é sensível.

-- ----------------------------------------------------------------------------
-- §4.6 billing_audit_log — trilha de auditoria (append-only)
-- ----------------------------------------------------------------------------
create table if not exists public.billing_audit_log (
  id uuid not null default gen_random_uuid(),
  entity text not null,
  entity_id uuid,
  action text not null,
  actor_id uuid,
  before jsonb,
  after jsonb,
  reason text,
  created_at timestamptz not null default now(),
  constraint billing_audit_log_pkey primary key (id),
  constraint billing_audit_log_entity_check
    check (entity in ('invoice', 'payment', 'link', 'session', 'settings', 'business')),
  -- RESTRICT: a trilha é imutável (append-only) e não aceita UPDATE; SET NULL
  -- seria incompatível com a imutabilidade e com a preservação histórica (§3.2).
  constraint billing_audit_log_actor_fkey
    foreign key (actor_id) references public.profiles (id) on delete restrict
);

create index if not exists billing_audit_log_entity_idx
  on public.billing_audit_log (entity, entity_id);
create index if not exists billing_audit_log_created_at_idx
  on public.billing_audit_log (created_at);
create index if not exists billing_audit_log_action_idx
  on public.billing_audit_log (action);

comment on table public.billing_audit_log is
  'Trilha de auditoria financeira, imutavel (append-only). before/after sem segredos, hashes de credenciais, IP bruto ou PII desnecessaria.';

-- Proteção contra alteração indevida: bloqueia UPDATE/DELETE/TRUNCATE (§13.8).
-- Criada por blocos guardados: só cria quando ausente; não substitui objeto
-- preexistente comprovadamente compatível (verificado no bloco 1).
do $guard_audit_fn$
begin
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'prevent_billing_audit_mutation' and p.pronargs = 0
  ) then
    execute $ddl$
      create function public.prevent_billing_audit_mutation()
      returns trigger
      language plpgsql
      security definer
      set search_path = pg_catalog
      as $fn$
      begin
        raise exception 'public.billing_audit_log e append-only: UPDATE/DELETE/TRUNCATE nao permitidos.'
          using errcode = '42501';
      end;
      $fn$;
    $ddl$;
  end if;
end $guard_audit_fn$;

revoke all on function public.prevent_billing_audit_mutation() from public, anon, authenticated;

do $guard_audit_trg_mut$
begin
  if not exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'public.billing_audit_log'::regclass
      and not t.tgisinternal and t.tgname = 'prevent_billing_audit_mutation'
  ) then
    execute $ddl$
      create trigger prevent_billing_audit_mutation
        before update or delete on public.billing_audit_log
        for each row
        execute function public.prevent_billing_audit_mutation();
    $ddl$;
  end if;
end $guard_audit_trg_mut$;

-- Bloqueio de TRUNCATE (statement-level) — §3.8.
do $guard_audit_trg_trunc$
begin
  if not exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'public.billing_audit_log'::regclass
      and not t.tgisinternal and t.tgname = 'prevent_billing_audit_truncate'
  ) then
    execute $ddl$
      create trigger prevent_billing_audit_truncate
        before truncate on public.billing_audit_log
        for each statement
        execute function public.prevent_billing_audit_mutation();
    $ddl$;
  end if;
end $guard_audit_trg_trunc$;

alter table public.billing_audit_log enable row level security;
-- Sem políticas: apenas a service_role (backend) acessa.

-- ----------------------------------------------------------------------------
-- §4.7.1 billing_rate_limits — controle atômico de tentativas
-- ----------------------------------------------------------------------------
create table if not exists public.billing_rate_limits (
  id uuid not null default gen_random_uuid(),
  key_hash text not null,
  scope text not null,
  attempts integer not null default 0,
  window_started_at timestamptz not null default now(),
  blocked_until timestamptz,
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint billing_rate_limits_pkey primary key (id),
  constraint billing_rate_limits_key_scope_uq unique (key_hash, scope),
  constraint billing_rate_limits_attempts_check check (attempts >= 0)
);

create index if not exists billing_rate_limits_expires_at_idx
  on public.billing_rate_limits (expires_at);

comment on column public.billing_rate_limits.key_hash is
  'HMAC(segredo, ip + scope) — nunca o IP em texto puro (§3.7/§13.6).';

alter table public.billing_rate_limits enable row level security;
-- Sem políticas: apenas a service_role (backend) acessa. key_hash não é reversível.

-- ----------------------------------------------------------------------------
-- §4.7 Colunas de preservação do estado anterior em businesses
-- (suspensão financeira). Preenchidas apenas na suspensão por inadimplência
-- e limpas apenas na reativação manual (§3.1.0/§7.4/§7.5).
-- ----------------------------------------------------------------------------
alter table public.businesses
  add column if not exists billing_suspended_at timestamptz;
alter table public.businesses
  add column if not exists billing_suspension_reason text;
alter table public.businesses
  add column if not exists billing_prev_status text;
alter table public.businesses
  add column if not exists billing_prev_lifecycle_state text;
alter table public.businesses
  add column if not exists billing_prev_lifecycle_reason text;

-- Índice parcial de apoio à rotina de inadimplência (§7.3).
create index if not exists businesses_billing_suspended_at_idx
  on public.businesses (billing_suspended_at)
  where billing_suspended_at is not null;

comment on column public.businesses.billing_prev_lifecycle_state is
  'Estado anterior de lifecycle_state (Migration 04), preservado na suspensao financeira.';
comment on column public.businesses.billing_prev_lifecycle_reason is
  'Motivo anterior de lifecycle_reason (Migration 04), preservado na suspensao financeira.';

-- ----------------------------------------------------------------------------
-- §3.4 Privilégios — revogação explícita para PUBLIC/anon/authenticated;
-- DML apenas para service_role (backend confiável). RLS permanece habilitada.
-- Não altera grants de tabelas fora do escopo (ex.: businesses/profiles).
-- ----------------------------------------------------------------------------
revoke all on
  public.billing_settings,
  public.business_invoices,
  public.invoice_payments,
  public.business_payment_links,
  public.business_payment_sessions,
  public.billing_audit_log,
  public.billing_rate_limits
  from public, anon, authenticated;

grant select, insert, update, delete on
  public.billing_settings,
  public.business_invoices,
  public.invoice_payments,
  public.business_payment_links,
  public.business_payment_sessions,
  public.billing_audit_log,
  public.billing_rate_limits
  to service_role;

commit;

-- ============================================================================
-- FIM DA MIGRATION 06
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Reversão (manual, SOMENTE se necessário — exige avaliação por causa de dados
-- financeiros e trilha de auditoria). Ordem inversa das dependências:
-- ----------------------------------------------------------------------------
--   drop trigger if exists prevent_invoice_payment_delete on public.invoice_payments;
--   drop function if exists public.prevent_invoice_payment_delete();
--   drop trigger if exists prevent_billing_audit_truncate on public.billing_audit_log;
--   drop trigger if exists prevent_billing_audit_mutation on public.billing_audit_log;
--   drop function if exists public.prevent_billing_audit_mutation();
--   drop index if exists public.businesses_billing_suspended_at_idx;
--   alter table public.businesses drop column if exists billing_prev_lifecycle_reason;
--   alter table public.businesses drop column if exists billing_prev_lifecycle_state;
--   alter table public.businesses drop column if exists billing_prev_status;
--   alter table public.businesses drop column if exists billing_suspension_reason;
--   alter table public.businesses drop column if exists billing_suspended_at;
--   drop table if exists public.billing_rate_limits;
--   drop table if exists public.billing_audit_log;
--   drop table if exists public.business_payment_sessions;
--   drop table if exists public.business_payment_links;
--   drop table if exists public.invoice_payments;
--   drop table if exists public.business_invoices;
--   drop table if exists public.billing_settings;
-- ----------------------------------------------------------------------------
