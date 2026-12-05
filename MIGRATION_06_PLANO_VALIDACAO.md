# MIGRATION 06 — PLANO DE VALIDAÇÃO, DIAGNÓSTICO E ROLLBACK

> **Artefato complementar da Migration** [06_billing_module.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/migrations/06_billing_module.sql)
> (Módulo Financeiro — Tem Aki no Bairro). Revisado na **Fase 3.1.4** para refletir
> exatamente o SQL corrigido: histórico de pagamentos permanente; FKs de perfil em
> `ON DELETE RESTRICT`; parâmetros comerciais fixos; e o **fechamento das guardas
> estruturais** — coluna obrigatória **AUSENTE** em tabela preexistente aborta;
> constraints/índices/funções/triggers conferidos pela **definição estrutural efetiva**.
> Em particular, a Fase 3.1.4 substituiu comparações frágeis por **equivalência
> semântica** e **completou** as verificações:
>
> - **CHECK** comparados pela expressão canônica deparsed pelo PostgreSQL (não por
>   fragmentos de texto), com normalização **CONSERVADORA** (preserva parênteses/aspas);
> - **defaults** comparados pela **expressão efetiva** normalizada (não por `LIKE`);
>   `DEFAULT NULL`/ausência de default é distinguido de um default definido;
> - **FKs** conferidas com **colunas de origem/destino com ordem**, schema de origem
>   e destino, `ON DELETE`, **`ON UPDATE`**, **`MATCH`**, **`DEFERRABLE`**,
>   **`DEFERRED`** e `convalidated`;
> - **índices** conferidos por schema, tabela proprietária, método `btree`,
>   **`indnkeyatts`/`indnatts`**, colunas/ordem, unicidade, parcialidade, predicado
>   efetivo, **`indclass`** (opclass default do tipo), **`indcollation`**,
>   **`indoption`**, `indisvalid` **e** `indisready`;
> - **funções** exigindo `public`, **0 argumentos e sem sobrecargas** (exatamente
>   uma assinatura), retorno `trigger`, **linguagem `plpgsql`**, `SECURITY DEFINER`,
>   `proconfig` **igual a** `['search_path=pg_catalog']` (não basta conter
>   `search_path` entre outras configurações) e **corpo efetivo compatível**;
> - **triggers** conferidos por tabela proprietária, função (schema+nome), `tgtype`,
>   `tgenabled='O'`, **`tgqual IS NULL`**, **`tgargs` vazio**, **`tgconstraint=0`**
>   (sem associação a constraint) e **sem tabelas de transição**; e
>   **nenhum trigger adicional desconhecido** é aceito nas tabelas protegidas.
>
> Funções e triggers são criados por **blocos guardados**, de modo que a execução
> repetida **não substitui** objetos compatíveis.
>
> **Modo desta fase:** documental. **Nenhum comando aqui foi executado.**
> As consultas da §1 e §2 são **somente SELECT**; os testes com escrita da §3
> são **testes futuros** em ambiente isolado.
>
> **Fonte normativa:** [ESPECIFICACAO_TECNICA_MODULO_FINANCEIRO.md](file:///c:/Projetos/Tem_Aki_no_Bairro/ESPECIFICACAO_TECNICA_MODULO_FINANCEIRO.md)
> (Fase 2.1) e [AUDITORIA_PRONTIDAO_MIGRATION_05.md](file:///c:/Projetos/Tem_Aki_no_Bairro/AUDITORIA_PRONTIDAO_MIGRATION_05.md).
> Este plano **não duplica** a especificação: referencia as seções e descreve
> apenas o que é verificável em banco.
>
> **Migrations 04 e 06 ainda NÃO estão autorizadas para aplicação.**

---

## 0. PRÉ-CONDIÇÃO BLOQUEANTE — MIGRATION 04 (completa)

A Migration 06 **não pode ser validada nem aplicada** enquanto a Migration 04 não
estiver aplicada e confirmada. O próprio SQL (bloco `0`) aborta (`errcode 55000`)
se qualquer componente abaixo estiver ausente ou **divergente da definição
esperada** — não basta o nome existir. A verificação **não** usa apenas `LIKE`:
combina colunas do catálogo (`relkind`, `conkey`, `indkey`) com o texto da
definição efetiva. A Migration 04 **não é modificada**; se a compatibilidade não
puder ser comprovada, a Migration 06 **aborta**.

```sql
-- 0.1 businesses e profiles devem ser tabelas comuns (relkind = 'r')
select c.relname, c.relkind, (c.relkind = 'r') as e_tabela_comum
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in ('businesses','profiles')
order by c.relname;

-- 0.2 Colunas do ciclo de vida em businesses (tipo + nulabilidade + default EFETIVO)
-- default_efetivo = EXPRESSÃO EFETIVA normalizada de forma CONSERVADORA: remove
-- APENAS o cast de tipo e os espaços, PRESERVANDO parênteses, aspas, operadores e o
-- conteúdo do literal — MESMA regra do bloco 0 do SQL; não é comparação por
-- fragmento/LIKE nem normalização destrutiva (não usa lower() nem remove [()]/aspas).
select column_name, data_type, is_nullable,
       regexp_replace(
         regexp_replace(column_default, '::[a-z_]+', '', 'g'),
         '\s+', '', 'g') as default_efetivo
from information_schema.columns
where table_schema = 'public' and table_name = 'businesses'
  and column_name in ('lifecycle_state','lifecycle_updated_at','lifecycle_reason')
order by column_name;

-- 0.3 Constraint do ciclo de vida (proprietária + coluna + validação + definição EFETIVA)
-- A definição efetiva é a expressão canônica deparsed pelo PostgreSQL (pg_get_constraintdef),
-- normalizada — o SQL compara EQUIVALÊNCIA semântica, não fragmentos de texto.
select con.conname, con.contype, con.convalidated,
       a.attname as coluna_proprietaria,
       pg_get_constraintdef(con.oid) as definicao
from pg_constraint con
join pg_class rel on rel.oid = con.conrelid
join pg_namespace nsp on nsp.oid = rel.relnamespace
join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any (con.conkey)
where nsp.nspname = 'public' and rel.relname = 'businesses'
  and con.conname = 'businesses_lifecycle_state_check';

-- 0.4 Índice do ciclo de vida (tabela proprietária + método + coluna + validade +
--     prontidão + estrutura efetiva: indnkeyatts/indnatts/indclass/indcollation/indoption)
select ic.relname as indice, tc.relname as tabela,
       icn.nspname as idx_schema, tcn.nspname as tbl_schema,
       am.amname as metodo,
       i.indisvalid, i.indisready, i.indisunique,
       (i.indpred is not null) as parcial,
       i.indnkeyatts, i.indnatts,
       array_length(i.indkey::int2[], 1) as qtd_colunas,
       (select count(*) from generate_series(0, i.indnkeyatts - 1) g
          join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[g]
          join pg_opclass oc on oc.oid = i.indclass[g]
          join pg_am oam on oam.oid = oc.opcmethod
        where oam.amname = 'btree' and oc.opcdefault and oc.opcintype = a.atttypid)
         as chaves_com_opclass_default,
       i.indcollation::text as indcollation,
       i.indoption::text as indoption,
       pg_get_indexdef(i.indexrelid) as definicao
from pg_index i
join pg_class ic on ic.oid = i.indexrelid
join pg_namespace icn on icn.oid = ic.relnamespace
join pg_class tc on tc.oid = i.indrelid
join pg_namespace tcn on tcn.oid = tc.relnamespace
join pg_am am on am.oid = ic.relam
where icn.nspname = 'public' and ic.relname = 'businesses_lifecycle_state_idx';

-- 0.5 profiles.status (exigência da Migration 04)
-- default efetivo pela EXPRESSÃO EFETIVA normalizada de forma CONSERVADORA (mesma
-- regra do bloco 0 do SQL: remove apenas cast e espaços; preserva parênteses/aspas).
select column_name, data_type, is_nullable,
       regexp_replace(
         regexp_replace(column_default, '::[a-z_]+', '', 'g'),
         '\s+', '', 'g') as default_efetivo
from information_schema.columns
where table_schema = 'public' and table_name = 'profiles'
  and column_name = 'status';
```

**Resultado esperado (8 itens revisados integralmente pelo bloco `0`):**
1. `businesses` = `relkind = 'r'` (tabela comum);
2. `profiles` = `relkind = 'r'` (tabela comum);
3. `businesses.lifecycle_state` = `text`, `NO`, default efetivo normalizado `active`;
4. `businesses.lifecycle_updated_at` = `timestamp with time zone`;
5. `businesses.lifecycle_reason` = `text`;
6. constraint `businesses_lifecycle_state_check`: proprietária de `businesses`,
   `contype = 'c'`, **`convalidated = true`**, coluna proprietária `lifecycle_state`,
   definição efetiva **equivalente** a
   `lifecycle_state in ('active','suspended','deactivated','closed')`
   (equivalência semântica da expressão canônica — não basta conter os fragmentos);
7. índice `businesses_lifecycle_state_idx`: sobre `businesses`, método `btree`,
   coluna única `lifecycle_state` (`qtd_colunas = 1`), **não parcial**, `indisunique = false`,
   **`indisvalid = true`** e **`indisready = true`**, `indnkeyatts=indnatts=1`, opclass
   default e sem opções de ordenação divergentes;
8. `profiles.status` = `text`, `NO`, default efetivo normalizado `active`.

**Se faltar ou divergir qualquer item → PARAR.** Não aplicar a Migration 06.
A Migration 06 **não** cria, corrige, altera ou substitui nenhum componente da
Migration 04 e **não corrige automaticamente** tabela/coluna/constraint/índice
preexistente. Se a compatibilidade estrutural **não puder ser comprovada**, a
migração **aborta** (`55000`).

---

## 1. CONSULTAS DE DIAGNÓSTICO (somente SELECT)

### 1.0 Classificação das verificações (estáticas × pós-aplicação × ambiente)

Para que o plano reflita o SQL final, cada verificação é classificada em três
categorias:

- **ESTÁTICA** — comprovável **sem aplicar** a migração, lendo apenas o catálogo
  (schema `public`). É o que o próprio SQL já executa nos blocos `0`/`1` e o que
  as consultas da §1 confirmam de forma independente (tipos, nulabilidade,
  defaults, constraints, índices, funções, triggers, privilégios, RLS). São
  verificações **determinísticas do estado do banco**.
- **PÓS-APLICAÇÃO** — só faz sentido **depois** que a migração foi aplicada
  (§2). Confirmam invariantes de dados e de comportamento (integridade
  fatura↔empresa↔pagamento, proteção de histórico, imutabilidade da auditoria,
  ausência de CASCADE indevido). Dependem de a migração ter criado os objetos.
- **DEPENDENTE DE AMBIENTE** — não é comprovável só pelo catálogo do banco;
  depende de fatores externos (comportamento transacional do SQL Editor do
  Supabase, `service_role`, ambiente de teste isolado para os testes com escrita
  da §3, e o estado prévio da Migration 04/05). Estão sinalizadas como
  **pendência** e não substituem as verificações estáticas.

> As consultas §1/§2 são **somente SELECT** (não alteram o banco). Os testes com
> escrita da §3 (incl. T19–T34) são **DEPENDENTES DE AMBIENTE** e exigem ambiente
> isolado.

### 1.1 Existência e tipo de relação das tabelas (item 1)

```sql
select t.nome,
       c.relkind,
       (c.relkind = 'r') as e_tabela_comum
from (values
  ('billing_settings'),('business_invoices'),('invoice_payments'),
  ('business_payment_links'),('business_payment_sessions'),
  ('billing_audit_log'),('billing_rate_limits')
) as t(nome)
left join pg_class c on c.relname = t.nome
  and c.relnamespace = 'public'::regnamespace
order by t.nome;
```

**Esperado:** as 7 linhas com `e_tabela_comum = true` (relkind `r`).

### 1.2 Tipos, nulabilidade e defaults das colunas (item 2)

```sql
select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'billing_settings','business_invoices','invoice_payments',
    'business_payment_links','business_payment_sessions',
    'billing_audit_log','billing_rate_limits')
order by table_name, ordinal_position;
```

**Conferir pontos sensíveis:**
- `business_invoices.due_date` = `date` (não `timestamptz`). (§3.5/§3.9)
- `*.amount_cents` = `integer` (nunca `float`/`numeric` monetário ambíguo). (§9)
- `business_payment_links.token_hash`, `business_payment_sessions.session_hash`,
  `billing_rate_limits.key_hash` = `text` (só hash; nunca credencial em claro).
- `invoice_payments.confirmed_at`, `billing_audit_log.created_at` = `timestamptz`, `not null`. (§3.7)
- `invoice_payments.credit_date` = `date` (data efetiva do crédito, separada de `confirmed_at`). (§3.5)
- `business_payment_sessions.abs_expires_at` = `timestamptz`, `not null`. (§3.10)

### 1.3 Chaves primárias (item 3)

```sql
select tc.table_name, tc.constraint_name, kcu.column_name
from information_schema.table_constraints tc
join information_schema.key_column_usage kcu
  on kcu.constraint_name = tc.constraint_name
 and kcu.table_schema = tc.table_schema
where tc.table_schema = 'public'
  and tc.constraint_type = 'PRIMARY KEY'
  and tc.table_name in (
    'billing_settings','business_invoices','invoice_payments',
    'business_payment_links','business_payment_sessions',
    'billing_audit_log','billing_rate_limits')
order by tc.table_name;
```

**Esperado:** as 7 tabelas com PK em `id uuid`.

### 1.4 Chaves estrangeiras e ações/atributos (item 4)

```sql
select conrelid::regclass as tabela, conname as constraint,
       confdeltype,                -- ON DELETE (r restrict · n set null · c cascade)
       confupdtype,                -- ON UPDATE (esperado 'a' = NO ACTION)
       confmatchtype,              -- MATCH      (esperado 's' = SIMPLE)
       condeferrable, condeferred, -- DEFERRABLE/DEFERRED (esperado false/false)
       convalidated,               -- FK validada (esperado true)
       pg_get_constraintdef(oid) as definicao
from pg_constraint
where contype = 'f'
  and connamespace = 'public'::regnamespace
  and conrelid::regclass::text in (
    'billing_settings','business_invoices','invoice_payments',
    'business_payment_links','business_payment_sessions',
    'billing_audit_log','billing_rate_limits')
order by tabela, conname;
```

`confdeltype`: `r` restrict · `n` set null · `c` cascade.
`confupdtype`: esperado `a` (NO ACTION) em todas · `confmatchtype`: esperado `s`
(SIMPLE) em todas · `condeferrable`/`condeferred`: esperado `false`/`false` ·
`convalidated`: esperado `true`.

**Conferir `on delete` (histórico preservado):**
- `business_invoices.business_id` → `restrict`;
- `invoice_payments.business_id`, `.confirmed_by`, **`.reversed_by`** → `restrict`;
- **`billing_audit_log.actor_id`** → `restrict` (§3.2 — compatível com a
  imutabilidade append-only);
- `business_payment_links.business_id` → `restrict`;
- `business_payment_sessions.business_id` → `restrict`;
- `business_payment_sessions.(link_id, business_id)` → **`cascade`** (única exceção,
  apenas entre link e suas sessões);
- `business_payment_links.created_by`, `billing_settings.updated_by` → `set null`
  (campos de conveniência, não de histórico).

### 1.5 FK composta pagamento ↔ fatura (item 5)

```sql
select conname, pg_get_constraintdef(oid) as definicao
from pg_constraint
where conrelid = 'public.invoice_payments'::regclass
  and conname = 'invoice_payments_invoice_business_fkey';
```

**Esperado:** `FOREIGN KEY (invoice_id, business_id) REFERENCES business_invoices(id, business_id) ON DELETE RESTRICT`.

Confirmar o alvo UNIQUE:

```sql
select conname, pg_get_constraintdef(oid) as definicao
from pg_constraint
where conrelid = 'public.business_invoices'::regclass
  and conname = 'business_invoices_id_business_uq';
```

### 1.6 Restrições UNIQUE (item 6)

```sql
select conrelid::regclass as tabela, conname, pg_get_constraintdef(oid) as definicao
from pg_constraint
where connamespace = 'public'::regnamespace and contype = 'u'
  and conrelid::regclass::text in (
    'billing_settings','business_invoices','invoice_payments',
    'business_payment_links','business_payment_sessions','billing_rate_limits')
order by tabela, conname;
```

**Conferir:**
- `business_invoices (business_id, competence)` — 1 fatura por negócio/competência;
- `business_invoices (id, business_id)` — alvo da FK composta;
- `business_payment_links.token_hash` único **e** `business_payment_links (id, business_id)`;
- `business_payment_sessions.session_hash` único;
- `billing_rate_limits (key_hash, scope)` único;
- `billing_settings.singleton` único.

Índice único **parcial** (não aparece em `pg_constraint`; ver 1.8):

```sql
select indexname, indexdef
from pg_indexes
where schemaname = 'public' and tablename = 'invoice_payments'
  and indexname = 'invoice_payments_confirmed_uq';
```

**Esperado:** `CREATE UNIQUE INDEX ... ON public.invoice_payments USING btree (invoice_id) WHERE (status = 'confirmed')`.

### 1.7 CHECK constraints — parâmetros comerciais FIXOS (item 7)

```sql
select conrelid::regclass as tabela, conname, pg_get_constraintdef(oid) as definicao
from pg_constraint
where connamespace = 'public'::regnamespace and contype = 'c'
  and conrelid::regclass::text in (
    'billing_settings','business_invoices','invoice_payments',
    'billing_audit_log','billing_rate_limits')
order by tabela, conname;
```

**Conferir as regras críticas (valores fixos aprovados, sem flexibilidade):**
- `billing_settings.amount_cents = 2000` e `business_invoices.amount_cents = 2000` (R$ 20,00);
- **`billing_settings.due_day = 15`** (vencimento);
- **`billing_settings.tolerance_days = 5`** (tolerância até o dia 20);
- **`billing_settings.suspension_day = 21`** (suspensão a partir do dia 21);
- `billing_settings.pix_key_type in ('cpf','cnpj','email','phone','random')`;
- `business_invoices.status in ('open','paid','overdue','exempt','canceled')`;
- `business_invoices.competence` = `^\d{4}-(0[1-9]|1[0-2])$` — **mês válido 01..12** (§3.9);
- `invoice_payments.amount_cents = 2000` — **quitação integral, sem parcial/excedente** (§3.5);
- `invoice_payments.status in ('confirmed','reversed')`;
- `invoice_payments_reversal_check` — `confirmed` sem estorno; `reversed` exige
  `reversed_at` e `reversed_by` (§3.6);
- `billing_audit_log.entity in ('invoice','payment','link','session','settings','business')`;
- `billing_rate_limits.attempts >= 0`.

> Os CHECKs de `billing_settings` são comparações de **igualdade** aos valores
> aprovados; o banco **não aceita** combinação incompatível com a regra comercial
> e **não há** flexibilidade não aprovada para o lançamento.
>
> **Critério da guarda estrutural (Fase 3.1.4):** o bloco `1(d)` do SQL **não**
> compara fragmentos de texto. Para cada CHECK obrigatório ele confere a **tabela
> proprietária** (`conrelid`), as **colunas envolvidas** (`conkey`), o **tipo** e o
> **`convalidated`**, e compara a **definição efetiva** deparsed pelo PostgreSQL
> (`pg_get_constraintdef`) com normalização **CONSERVADORA** — remove apenas casts e
> espaços e **PRESERVA parênteses, aspas, operadores e agrupamentos** (não há remoção
> indiscriminada de parênteses, que alteraria precedência/semântica, ex.: o regex
> `'^\d{4}-(0[1-9]|1[0-2])$'`). A comparação é feita contra a **forma canônica** que o
> PostgreSQL produz (ex.: `in (...)` deparseia como `= ANY (ARRAY[...])`, cada
> comparação é parentetizada). Conteúdo divergente (ex.: `due_day between 1 and 28`
> em vez de `due_day = 15`) reprova e **aborta** (`55000`).

### 1.8 Índices — estrutura efetiva (item 8)

Definição textual (visão rápida):

```sql
select tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename in (
    'billing_settings','business_invoices','invoice_payments',
    'business_payment_links','business_payment_sessions',
    'billing_audit_log','billing_rate_limits','businesses')
  and (tablename <> 'businesses' or indexname like 'businesses_billing_%')
order by tablename, indexname;
```

Estrutura **efetiva** por catálogo (schema do índice e da tabela, método,
`indnkeyatts`/`indnatts`, unicidade, parcialidade, predicado, `indclass`,
`indcollation`, `indoption`, `indisvalid`, `indisready`) — é esta a forma
comparada pela guarda `1(e)`:

```sql
select ic.relname as indice,
       icn.nspname as idx_schema,
       tc.relname as tabela,
       tcn.nspname as tbl_schema,
       am.amname as metodo,
       i.indnkeyatts, i.indnatts,
       i.indisunique, (i.indpred is not null) as parcial,
       pg_get_expr(i.indpred, i.indrelid) as predicado,
       i.indisvalid, i.indisready,
       (select count(*) from generate_series(0, i.indnkeyatts - 1) g
          join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[g]
          join pg_opclass oc on oc.oid = i.indclass[g]
          join pg_am oam on oam.oid = oc.opcmethod
        where oam.amname = 'btree' and oc.opcdefault and oc.opcintype = a.atttypid)
         as chaves_com_opclass_default,
       i.indcollation::text as indcollation,
       i.indoption::text as indoption,
       pg_get_indexdef(i.indexrelid) as definicao
from pg_index i
join pg_class ic on ic.oid = i.indexrelid
join pg_namespace icn on icn.oid = ic.relnamespace
join pg_class tc on tc.oid = i.indrelid
join pg_namespace tcn on tcn.oid = tc.relnamespace
join pg_am am on am.oid = ic.relam
where icn.nspname = 'public'
  and ic.relname in (
    'business_invoices_competence_idx','business_invoices_status_idx',
    'business_invoices_due_date_idx','invoice_payments_confirmed_uq',
    'invoice_payments_invoice_idx','invoice_payments_business_idx',
    'invoice_payments_confirmed_at_idx','business_payment_links_business_idx',
    'business_payment_links_expires_at_idx','business_payment_sessions_link_idx',
    'business_payment_sessions_abs_expires_idx','billing_audit_log_entity_idx',
    'billing_audit_log_created_at_idx','billing_audit_log_action_idx',
    'billing_rate_limits_expires_at_idx','businesses_billing_suspended_at_idx')
order by ic.relname;
```

**Esperado:** `business_invoices_competence_idx`, `_status_idx`, `_due_date_idx`;
`invoice_payments_invoice_idx`, `_business_idx`, `_confirmed_at_idx`, `_confirmed_uq`;
`business_payment_links_business_idx`, `_expires_at_idx`;
`business_payment_sessions_link_idx`, `_abs_expires_idx`;
`billing_audit_log_entity_idx`, `_created_at_idx`, `_action_idx`;
`billing_rate_limits_expires_at_idx`;
`businesses_billing_suspended_at_idx` (parcial, `WHERE billing_suspended_at IS NOT NULL`).

Para **cada** índice: `idx_schema`/`tbl_schema` = `public`; `metodo = btree`;
`indnkeyatts = indnatts = nº de colunas-chave` (sem colunas `INCLUDE` extras);
`indisvalid = true` e `indisready = true`; `indisunique`/`parcial` conformes;
`chaves_com_opclass_default` = `indnkeyatts` (todas as colunas-chave usam a
opclass **default** do tipo sob `btree`); `indcollation` = `0` (não colacionável)
ou a collation `default`; `indoption` sem opções divergentes de ordenação
(ASC/NULLS LAST). Os 2 parciais têm predicado efetivo
`(status = 'confirmed')` e `(billing_suspended_at IS NOT NULL)`, respectivamente.

> **Revisão do `businesses_lifecycle_state_idx` (índice da Migration 04):** deve
> ser `btree`, coluna única `lifecycle_state`, **não parcial**, `indisunique=false`,
> **`indisvalid=true`**, **`indisready=true`**, `indnkeyatts=indnatts=1`, opclass
> default do tipo da coluna e sem opções de ordenação divergentes (§0.4).

### 1.9 RLS habilitada (item 9)

```sql
select c.relname as tabela, c.relrowsecurity as rls_habilitada
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in (
    'billing_settings','business_invoices','invoice_payments',
    'business_payment_links','business_payment_sessions',
    'billing_audit_log','billing_rate_limits')
order by c.relname;
```

**Esperado:** `rls_habilitada = true` para as 7 tabelas.

### 1.10 Privilégios efetivos e funções (item 10)

```sql
-- 1.10a Nenhuma policy criada (acesso só via service_role)
select schemaname, tablename, policyname, roles, cmd
from pg_policies
where schemaname = 'public'
  and tablename in (
    'billing_settings','business_invoices','invoice_payments',
    'business_payment_links','business_payment_sessions',
    'billing_audit_log','billing_rate_limits');

-- 1.10b Nenhum privilégio para PUBLIC/anon/authenticated (esperado: vazio)
select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in (
    'billing_settings','business_invoices','invoice_payments',
    'business_payment_links','business_payment_sessions',
    'billing_audit_log','billing_rate_limits')
  and grantee in ('PUBLIC','anon','authenticated')
order by grantee, table_name, privilege_type;

-- 1.10c service_role possui os privilégios necessários (esperado: SELECT/INSERT/UPDATE/DELETE)
select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in (
    'billing_settings','business_invoices','invoice_payments',
    'business_payment_links','business_payment_sessions',
    'billing_audit_log','billing_rate_limits')
  and grantee = 'service_role'
order by table_name, privilege_type;

-- 1.10d Funções de proteção: assinatura única (sem sobrecarga), linguagem, retorno,
--       SECURITY DEFINER, proconfig exato, corpo efetivo e sem execução por PUBLIC/anon/authenticated
select p.proname,
       count(*) over (partition by p.proname) as assinaturas,   -- esperado: 1 (sem sobrecarga)
       p.pronargs, p.prorettype::regtype as retorno,
       l.lanname as linguagem,
       p.prosecdef,
       p.proconfig,
       array_to_string(p.proconfig, ',') as config_str,
       regexp_replace(p.prosrc, '\s+', '', 'g') as corpo_normalizado
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
join pg_language l on l.oid = p.prolang
where n.nspname = 'public'
  and p.proname in ('prevent_billing_audit_mutation','prevent_invoice_payment_delete');

select routine_name, grantee, privilege_type
from information_schema.routine_privileges
where routine_schema = 'public'
  and routine_name in ('prevent_billing_audit_mutation','prevent_invoice_payment_delete');
```

**Esperado:** 1.10a vazio; 1.10b vazio; 1.10c com `INSERT/SELECT/UPDATE/DELETE` em cada tabela;
1.10d para cada função: **exatamente 1 assinatura** (`assinaturas = 1` — sobrecarga
reprova), `pronargs = 0`, `retorno = trigger`, `linguagem = plpgsql`,
`prosecdef = true`, `proconfig` **igual a** `['search_path=pg_catalog']` (aceita
apenas essa configuração — **não** basta conter `search_path` entre outras, e
qualquer configuração adicional reprova), **corpo efetivo** correspondente a
`begin raise exception '<mensagem>' using errcode = '42501'; end;` e sem
`PUBLIC`/`anon`/`authenticated` nas concessões de execução.

### 1.11 Colunas `billing_*` em businesses (item 13)

```sql
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public' and table_name = 'businesses'
  and column_name in (
    'billing_suspended_at','billing_suspension_reason','billing_prev_status',
    'billing_prev_lifecycle_state','billing_prev_lifecycle_reason')
order by column_name;
```

**Esperado:** 5 colunas presentes (`billing_suspended_at` = `timestamptz`; demais `text`, anuláveis).

### 1.12 Compatibilidade com a Migration 05 (item 14)

```sql
select tgname, tgenabled
from pg_trigger
where tgrelid = 'public.profiles'::regclass
  and not tgisinternal
  and tgname = 'prevent_profile_role_escalation';
```

**Esperado:** `tgenabled = 'O'`. A Migration 06 **não** altera `profiles`, nem cria
policy em `profiles`, nem substitui o trigger da Migration 05.

### 1.13 Inventário de nomes-alvo por TIPO de objeto e classificação (item 15)

Verifica **qualquer** tipo de objeto PostgreSQL que ocupe um nome-alvo — não
apenas tabelas. Cobre: relações de todos os `relkind` (tabela `r`, particionada
`p`, view `v`, materializada `m`, sequência `S`, índice `i`, foreign table `f`),
constraints, funções/procedimentos e triggers.

**Quatro situações possíveis. As duas últimas INTERROMPEM a migração:**

| Situação | Significado | Ação da Migration 06 |
|----------|-------------|----------------------|
| **AUSENTE (pode ser criado)** | Nenhum objeto com o nome-alvo existe | Cria o objeto (`IF NOT EXISTS` ou bloco guardado) |
| **EXISTENTE-COMPATÍVEL** | Existe e a definição estrutural confere integralmente | **Mantém** como está (no-op; nada é substituído) |
| **EXISTENTE-INCOMPATÍVEL** | Existe, mas a definição diverge (coluna/tipo/default, constraint, índice, função, trigger) | **ABORTA** (`55000`) |
| **COMPATIBILIDADE-NÃO-COMPROVÁVEL** | Existe, mas não é possível provar equivalência: `relkind` diferente; coluna obrigatória **ausente**; constraint com nome em outra tabela, colunas divergentes ou definição de CHECK não equivalente; índice `indisvalid`/`indisready` falso, método ≠ `btree` ou predicado divergente; função com `proconfig` diferente de `['search_path=pg_catalog']` (search_path adicional ou qualquer configuração incompatível); trigger desabilitado, com `tgtype` divergente ou apontando para função de outro schema | **ABORTA** (`55000`) |

> `CREATE TABLE IF NOT EXISTS` **não** é validação estrutural. Um objeto
> preexistente só é mantido quando o bloco `1` comprova a compatibilidade
> integral; caso contrário a migração **aborta sem substituir** e **sem corrigir
> automaticamente** nada.

```sql
-- Inventário por tipo de objeto (ANTES de aplicar: NADA deve existir com os nomes-alvo)
-- Relações com QUALQUER relkind (tabela/view/matview/sequência/índice/particionada/FDW):
select 'relacao:' || c.relkind as tipo, c.relname as nome
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in (
    'billing_settings','business_invoices','invoice_payments',
    'business_payment_links','business_payment_sessions',
    'billing_audit_log','billing_rate_limits')
union all
-- Índices com nomes-alvo (também aparecem como pg_class relkind='i'):
select 'indice', ic.relname
from pg_class ic join pg_namespace n on n.oid = ic.relnamespace
where n.nspname = 'public' and ic.relkind = 'i'
  and ic.relname in (
    'business_invoices_competence_idx','business_invoices_status_idx',
    'business_invoices_due_date_idx','invoice_payments_confirmed_uq',
    'invoice_payments_invoice_idx','invoice_payments_business_idx',
    'invoice_payments_confirmed_at_idx','business_payment_links_business_idx',
    'business_payment_links_expires_at_idx','business_payment_sessions_link_idx',
    'business_payment_sessions_abs_expires_idx','billing_audit_log_entity_idx',
    'billing_audit_log_created_at_idx','billing_audit_log_action_idx',
    'billing_rate_limits_expires_at_idx','businesses_billing_suspended_at_idx')
union all
-- Constraints com nomes-alvo (bloco 1(d): proprietária/tipo/colunas/ON DELETE/CHECKs):
select 'constraint', con.conname
from pg_constraint con join pg_namespace n on n.oid = con.connamespace
where n.nspname = 'public'
  and con.conname in (
    'billing_settings_pkey','billing_settings_singleton_uq','billing_settings_singleton_check',
    'billing_settings_amount_check','billing_settings_pix_key_type_check',
    'billing_settings_due_day_check','billing_settings_tolerance_days_check',
    'billing_settings_suspension_day_check','billing_settings_updated_by_fkey',
    'business_invoices_pkey','business_invoices_business_competence_uq',
    'business_invoices_id_business_uq','business_invoices_amount_check',
    'business_invoices_status_check','business_invoices_competence_check',
    'business_invoices_business_fkey',
    'invoice_payments_pkey','invoice_payments_amount_check','invoice_payments_status_check',
    'invoice_payments_reversal_check','invoice_payments_invoice_business_fkey',
    'invoice_payments_business_fkey','invoice_payments_confirmed_by_fkey',
    'invoice_payments_reversed_by_fkey',
    'business_payment_links_pkey','business_payment_links_token_hash_uq',
    'business_payment_links_id_business_uq','business_payment_links_business_fkey',
    'business_payment_links_created_by_fkey',
    'business_payment_sessions_pkey','business_payment_sessions_session_hash_uq',
    'business_payment_sessions_link_business_fkey','business_payment_sessions_business_fkey',
    'billing_audit_log_pkey','billing_audit_log_entity_check','billing_audit_log_actor_fkey',
    'billing_rate_limits_pkey','billing_rate_limits_key_scope_uq','billing_rate_limits_attempts_check')
union all
-- Funções/procedimentos com nomes-alvo:
select 'funcao', p.proname
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('prevent_billing_audit_mutation','prevent_invoice_payment_delete')
union all
-- Triggers com nomes-alvo: a linha mostra TABELA proprietária, FUNÇÃO executada
-- (schema + nome), ESTADO (tgenabled) + tgtype + qualificação (tgqual) + args
-- (tamanho de tgargs) + vínculo a constraint (tgconstraint) + tabelas de transição.
-- O join com pg_proc/pg_namespace NÃO filtra o schema da função — se um trigger de
-- nome-alvo apontar para função de OUTRO schema, o schema real aparece.
select 'trigger',
       t.tgname
         || ' | tabela=' || t.tgrelid::regclass::text
         || ' | funcao=' || n.nspname || '.' || p.proname
         || ' | tgenabled=' || t.tgenabled
         || ' | tgtype=' || t.tgtype
         || ' | tgqual=' || coalesce(t.tgqual::text, 'NULL')
         || ' | tgargs_bytes=' || octet_length(t.tgargs)
         || ' | tgconstraint=' || t.tgconstraint
         || ' | tgoldtable=' || coalesce(t.tgoldtable::text, 'NULL')
         || ' | tgnewtable=' || coalesce(t.tgnewtable::text, 'NULL')
from pg_trigger t
join pg_proc p on p.oid = t.tgfoid
join pg_namespace n on n.oid = p.pronamespace
where not t.tgisinternal
  and t.tgname in ('prevent_billing_audit_mutation','prevent_billing_audit_truncate','prevent_invoice_payment_delete')
order by tipo, nome;
```

Verificação de **triggers ADICIONAIS desconhecidos** nas tabelas protegidas
(esperado: **vazio** — qualquer linha é incompatível e a migração **aborta**):

```sql
select t.tgrelid::regclass as tabela, t.tgname, t.tgenabled
from pg_trigger t
where not t.tgisinternal
  and t.tgrelid in ('public.billing_audit_log'::regclass, 'public.invoice_payments'::regclass)
  and t.tgname not in (
        'prevent_billing_audit_mutation','prevent_billing_audit_truncate',
        'prevent_invoice_payment_delete');
```

**Três triggers esperados (após aplicação) — tabela proprietária, função e estado:**

| trigger | tabela proprietária | função (schema.nome) | tgtype | tgenabled | tgqual | tgargs | tgconstraint | transição |
|---------|---------------------|----------------------|--------|-----------|--------|--------|--------------|-----------|
| `prevent_billing_audit_mutation` | `billing_audit_log` | `public.prevent_billing_audit_mutation` | 27 (BEFORE UPDATE\|DELETE, ROW) | `O` | `NULL` | vazio | `0` | `NULL` |
| `prevent_billing_audit_truncate` | `billing_audit_log` | `public.prevent_billing_audit_mutation` | 34 (BEFORE TRUNCATE, STATEMENT) | `O` | `NULL` | vazio | `0` | `NULL` |
| `prevent_invoice_payment_delete` | `invoice_payments` | `public.prevent_invoice_payment_delete` | 11 (BEFORE DELETE, ROW) | `O` | `NULL` | vazio | `0` | `NULL` |

Qualquer trigger de nome-alvo com tabela, função (schema/nome), `tgtype`,
`tgenabled`, `tgqual` (não nulo = qualificação `WHEN`), `tgargs` (não vazio),
`tgconstraint` (≠ 0, associação a constraint) ou tabelas de transição
(`tgoldtable`/`tgnewtable` não nulos) divergentes é **EXISTENTE-INCOMPATÍVEL** →
a migração **aborta** (`55000`). Um **trigger adicional** não previsto nas tabelas
protegidas também **aborta** (não é removido automaticamente).

**Como o bloco `1` do SQL classifica cada nome-alvo:**

- **AUSENTE → pode ser criado.** Tabela/coluna/índice seguem com `IF NOT EXISTS`;
  função/trigger são criados por bloco guardado `DO ... IF NOT EXISTS ...`.
- **EXISTENTE-COMPATÍVEL → mantido.** Compara, por objeto: tabela (`relkind='r'`);
  coluna (tipo + nulabilidade + **default pela expressão efetiva normalizada**);
  constraint (proprietária `conrelid`, tipo, colunas de origem/destino **com ordem**,
  `ON DELETE`, **`ON UPDATE`**, **`MATCH`**, **`DEFERRABLE`/`DEFERRED`**,
  **CHECKs por equivalência semântica da definição efetiva**, `convalidated`);
  índice (schema+tabela proprietária, método `btree`, **`indnkeyatts`/`indnatts`**,
  colunas e ordem, unicidade, parcialidade, predicado efetivo, **`indclass`**,
  **`indcollation`**, **`indoption`**, `indisvalid` **e** `indisready`); função (`public`,
  **1 assinatura (sem sobrecarga)**, 0 argumentos, retorno `trigger`, **linguagem `plpgsql`**,
  `SECURITY DEFINER`, `proconfig` **igual a** `['search_path=pg_catalog']` — sem
  configuração adicional — e **corpo efetivo**); trigger (tabela proprietária,
  função associada por schema+nome, `tgtype`, `tgenabled='O'`, `tgqual IS NULL`,
  `tgargs` vazio, `tgconstraint=0`, sem tabelas de transição).
- **EXISTENTE-INCOMPATÍVEL / NÃO-COMPROVÁVEL → aborta.** `raise exception ...
  errcode = '55000'`, enumerando o item; **nada é substituído nem removido**.
  Inclui a existência de **trigger adicional desconhecido** nas tabelas protegidas.

**Interpretação:**
- **Antes** da aplicação: resultado **vazio** — nada com nome-alvo → tudo
  “AUSENTE e pode ser criado”;
- **Depois** da aplicação: 7 tabelas + 16 índices + as constraints listadas +
  2 funções + 3 triggers, todos “EXISTENTE-COMPATÍVEL”.

> O bloco `1` do SQL **não** confia apenas na presença do nome: compara `relkind`,
> colunas/tipos/nulabilidade/defaults, constraints + `confdeltype`/`confupdtype`/
> `confmatchtype`/`condeferrable`/colunas, índices com colunas/parcialidade/predicado/
> validade/prontidão/`indclass`/`indcollation`/`indoption`, funções com
> `prosecdef`/`proconfig`/linguagem/corpo/sem-sobrecarga e triggers com função
> associada/`tgtype`/`tgenabled`/`tgqual`/`tgargs`/`tgconstraint`/transição.
> Se um objeto com nome-alvo existir e a compatibilidade **não puder ser
> comprovada**, a migração **aborta sem substituí-lo**.

---

## 2. TESTES DE INTEGRIDADE E SEGURANÇA (somente leitura)

Executáveis após a aplicação.

### 2.1 Integridade fatura ↔ empresa ↔ pagamento

```sql
-- 2.1a Nenhum pagamento com empresa diferente da fatura (FK composta torna impossível)
select p.id, p.invoice_id, p.business_id as p_business, i.business_id as i_business
from public.invoice_payments p
join public.business_invoices i on i.id = p.invoice_id
where p.business_id <> i.business_id;

-- 2.1b Nenhuma fatura órfã
select count(*) as faturas_sem_empresa
from public.business_invoices i
left join public.businesses b on b.id = i.business_id
where b.id is null;

-- 2.1c No máximo 1 confirmação vigente por fatura
select invoice_id, count(*)
from public.invoice_payments
where status = 'confirmed'
group by invoice_id having count(*) > 1;

-- 2.1d Nenhuma sessão apontando para link de outro negócio (FK composta)
select s.id, s.link_id, s.business_id as s_business, l.business_id as l_business
from public.business_payment_sessions s
join public.business_payment_links l on l.id = s.link_id
where s.business_id <> l.business_id;
```

**Esperado:** 2.1a/2.1c/2.1d vazios; 2.1b = 0.

### 2.2 Proteção do histórico financeiro

```sql
-- 2.2a Inventário COMPLETO das FKs do módulo: origem → destino, colunas (com ordem),
-- ON DELETE, ON UPDATE, MATCH, DEFERRABLE/DEFERRED e validação. Cobre TODAS as
-- tabelas do módulo, inclusive business_payment_sessions (cuja FK composta com o
-- link é o ÚNICO cascade previsto).
select con.conrelid::regclass as tabela_origem,
       con.conname as constraint,
       (select string_agg(a.attname, ',' order by k.ord)
          from unnest(con.conkey::int2[]) with ordinality as k(attnum, ord)
          join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum) as colunas_origem,
       con.confrelid::regclass as tabela_destino,
       (select string_agg(a.attname, ',' order by k.ord)
          from unnest(con.confkey::int2[]) with ordinality as k(attnum, ord)
          join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.attnum) as colunas_destino,
       con.confdeltype,   -- ON DELETE (r restrict · n set null · c cascade)
       con.confupdtype,   -- ON UPDATE (esperado 'a' = NO ACTION)
       con.confmatchtype, -- MATCH      (esperado 's' = SIMPLE)
       con.condeferrable, con.condeferred, con.convalidated
from pg_constraint con
where con.contype = 'f' and con.connamespace = 'public'::regnamespace
  and con.conrelid::regclass::text in (
    'billing_settings','business_invoices','invoice_payments',
    'business_payment_links','business_payment_sessions',
    'billing_audit_log','billing_rate_limits')
order by tabela_origem, constraint;
```

`confdeltype`: `r` restrict · `n` set null · `c` cascade. Em **todas** as 11 FKs:
`confupdtype = a` (NO ACTION), `confmatchtype = s` (SIMPLE), `condeferrable = false`,
`condeferred = false`, `convalidated = true`.

**Inventário esperado (11 FKs; `billing_rate_limits` não possui FK):**

| origem | constraint | colunas origem | destino | colunas destino | ON DELETE |
|--------|-----------|----------------|---------|-----------------|-----------|
| `billing_settings` | `billing_settings_updated_by_fkey` | `updated_by` | `profiles` | `id` | `n` (set null) |
| `business_invoices` | `business_invoices_business_fkey` | `business_id` | `businesses` | `id` | `r` (restrict) |
| `invoice_payments` | `invoice_payments_invoice_business_fkey` | `invoice_id,business_id` | `business_invoices` | `id,business_id` | `r` |
| `invoice_payments` | `invoice_payments_business_fkey` | `business_id` | `businesses` | `id` | `r` |
| `invoice_payments` | `invoice_payments_confirmed_by_fkey` | `confirmed_by` | `profiles` | `id` | `r` |
| `invoice_payments` | `invoice_payments_reversed_by_fkey` | `reversed_by` | `profiles` | `id` | `r` |
| `business_payment_links` | `business_payment_links_business_fkey` | `business_id` | `businesses` | `id` | `r` |
| `business_payment_links` | `business_payment_links_created_by_fkey` | `created_by` | `profiles` | `id` | `n` (set null) |
| **`business_payment_sessions`** | **`business_payment_sessions_link_business_fkey`** | **`link_id,business_id`** | **`business_payment_links`** | **`id,business_id`** | **`c` (cascade)** |
| `business_payment_sessions` | `business_payment_sessions_business_fkey` | `business_id` | `businesses` | `id` | `r` |
| `billing_audit_log` | `billing_audit_log_actor_fkey` | `actor_id` | `profiles` | `id` | `r` |

**Conferência:**
- **Nenhum** `c` (cascade) em `business_invoices`/`invoice_payments`/`billing_audit_log`;
- `restrict` em `invoice_payments.reversed_by` e `billing_audit_log.actor_id` (§3.2);
- O **único** `cascade` de toda a migração é
  `business_payment_sessions_link_business_fkey` (link → suas sessões), com par
  composto `(link_id, business_id) → business_payment_links(id, business_id)`;
- Todas as FKs com `convalidated = true`.

### 2.3 Imutabilidade da auditoria e proteção de pagamento

```sql
-- 2.3a Funções de proteção: assinatura única, linguagem, retorno, SECURITY DEFINER,
--      proconfig exato e corpo efetivo
select p.proname,
       (select count(*) from pg_proc p2 join pg_namespace n2 on n2.oid = p2.pronamespace
          where n2.nspname = 'public' and p2.proname = p.proname) as assinaturas,
       p.pronargs, p.prorettype::regtype as retorno,
       l.lanname as linguagem, p.prosecdef, p.proconfig,
       regexp_replace(p.prosrc, '\s+', '', 'g') as corpo_normalizado
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
join pg_language l on l.oid = p.prolang
where n.nspname = 'public'
  and p.proname in ('prevent_billing_audit_mutation','prevent_invoice_payment_delete');

-- 2.3b Triggers de proteção (tgenabled = 'O'); tgtype esperado:
--       prevent_billing_audit_mutation  = 27 (BEFORE UPDATE|DELETE, ROW)
--       prevent_billing_audit_truncate  = 34 (BEFORE TRUNCATE, STATEMENT)
--       prevent_invoice_payment_delete  = 11 (BEFORE DELETE, ROW)
select t.tgname, t.tgenabled, t.tgtype, p.proname as funcao,
       c.relname as tabela,
       t.tgqual is null as sem_qualificacao,
       octet_length(t.tgargs) = 0 as sem_args,
       t.tgconstraint = 0::oid as sem_constraint,
       (t.tgoldtable is null and t.tgnewtable is null) as sem_transicao
from pg_trigger t
join pg_proc p on p.oid = t.tgfoid
join pg_namespace n on n.oid = p.pronamespace
join pg_class c on c.oid = t.tgrelid
where not t.tgisinternal
  and t.tgname in ('prevent_billing_audit_mutation','prevent_billing_audit_truncate','prevent_invoice_payment_delete')
order by t.tgname;
```

**Esperado:** 2.3a para cada função: `assinaturas = 1` (sem sobrecarga), `pronargs = 0`,
`retorno = trigger`, `linguagem = plpgsql`, `prosecdef = true` e `proconfig`
**igual a** `['search_path=pg_catalog']` (sem configuração adicional), com o corpo
efetivo esperado; 2.3b os 3 triggers presentes, habilitados (`tgenabled = 'O'`),
com os `tgtype` acima, `sem_qualificacao`/`sem_args`/`sem_constraint`/`sem_transicao`
= `true` e apontando para a função correta (schema `public`).

> Verificação **DEPENDENTE DE AMBIENTE** (§0/§2): além do catálogo, os testes T5
> (imutabilidade) e T14/T15 (proteção de pagamento) só podem ser comprovados com
> exercício de escrita em ambiente isolado.

---

## 3. TESTES FUTUROS (escrita) — ambiente isolado, NÃO executar agora

> Seção **descritiva**. Executar apenas com autorização expressa e em ambiente de
> teste (ou em transação com `ROLLBACK`). **Na produção, nenhum INSERT/UPDATE/DELETE.**
> Os testes **T19–T34** manipulam objetos/definições (guardas estruturais) e exigem
> ambiente **isolado**.

| # | Teste | Objetivo | Verificação |
|---|-------|----------|-------------|
| T1 | Duplicidade de fatura | `(business_id, competence)` repetido falha | `23505` |
| T2 | FK composta pagamento | `business_id` ≠ da fatura falha | `23503` |
| T3 | Quitação única | 2ª confirmação `confirmed` na mesma fatura falha | `23505` (índice parcial) |
| T4 | Valor fixo | `amount_cents` ≠ 2000 em fatura/settings/pagamento falha | `23514` |
| T5 | **Imutabilidade da auditoria** | `UPDATE` e `DELETE` (row) falham; `TRUNCATE` (statement) falha | `42501` |
| T6 | Preservação de histórico (negócio) | `DELETE` de negócio com fatura/pagamento/auditoria falha | `23503` (restrict) |
| T7 | Singleton de settings | 2ª linha em `billing_settings` falha | `23505` |
| T8 | Rate limit atômico | `(key_hash, scope)` duplicado falha | `23505` |
| T9 | RLS sem policy | `SELECT` como `anon`/`authenticated` nega/vazio | 0 linhas/permissão |
| T10 | Sessões por link | `DELETE` do link remove sessões (cascade), **não** toca faturas | sessões=0; faturas intactas |
| T11 | Competência mês inválido | `competence='2027-13'` (e `'2027-00'`) falha | `23514` |
| T12 | Sessão × link cruzado | sessão com `business_id` ≠ do link falha | `23503` (FK composta) |
| T13 | Estorno consistente | `reversed` sem `reversed_at`/`reversed_by` falha; `confirmed` com estorno falha | `23514` |
| T14 | **Exclusão de pagamento CONFIRMADO** | `DELETE` de pagamento `confirmed` falha | `42501` |
| T15 | **Exclusão de pagamento ESTORNADO** | `DELETE` de pagamento `reversed` **também** falha | `42501` |
| T16 | **Exclusão de perfil referenciado pela auditoria** | `DELETE` de `profiles` referenciado por `billing_audit_log.actor_id` falha | `23503` (restrict) |
| T17 | **Exclusão de perfil referenciado por estorno** | `DELETE` de `profiles` referenciado por `invoice_payments.reversed_by` falha | `23503` (restrict) |
| T18 | **Configurações comerciais incompatíveis** | `INSERT`/`UPDATE` em `billing_settings` com `amount_cents`≠2000, `due_day`≠15, `tolerance_days`≠5 ou `suspension_day`≠21 falha | `23514` |
| T19 | **Objeto preexistente incompatível** | existindo tabela/coluna/constraint/índice/função com nome-alvo e definição divergente, a migração aborta **sem substituir** | `55000` |
| T20 | **Trigger de pagamento preexistente incompatível** | existindo trigger `prevent_invoice_payment_delete` com função/tipo divergentes, a migração aborta | `55000` |
| T21 | **Integridade dos objetos da Migration 04** | com `lifecycle_state`/constraint/índice/`profiles.status` divergentes, a migração aborta no bloco 0 | `55000` |
| T22 | **Segunda execução da migração** | rodar a migração 2× em **ambiente isolado**: sem erro, sem duplicar/substituir objetos, sem perda de dados | sem erro |
| T23 | **Coluna obrigatória AUSENTE em tabela preexistente** | tabela com nome-alvo existente **sem** uma coluna obrigatória (ex.: `billing_settings.suspension_day` removida): a migração aborta — `CREATE TABLE IF NOT EXISTS` não valida estrutura | `55000` (`coluna ... AUSENTE`) |
| T24 | **Constraint com nome correto, mas tabela/colunas incorretas** | criar `invoice_payments_reversed_by_fkey` com `conrelid` em OUTRA tabela, ou com colunas de origem/destino trocadas: aborta (não aceita só o nome) | `55000` (proprietária/colunas) |
| T25 | **CHECK com definição divergente** | `billing_settings_due_day_check` existente, mas definido como `due_day between 1 and 28` (≠ `due_day = 15`): aborta | `55000` (definição divergente) |
| T26 | **Função preexistente com `search_path` divergente ou configuração adicional** | `prevent_billing_audit_mutation()` com `set search_path = public`, ou **sem** `proconfig`, ou com **configuração adicional** (ex.: `search_path=pg_catalog` **e** `search_path=public`): aborta — não basta “conter” `search_path` | `55000` (função incompatível) |
| T27 | **Trigger desabilitado** | trigger `prevent_invoice_payment_delete` existente com `tgenabled = 'D'` (desabilitado): aborta — trigger desabilitado é incompatível | `55000` (trigger incompatível) |
| T28 | **Trigger associado a função de outro schema** | trigger existente apontando para função homônima em outro schema (ex.: `outro.prevent_billing_audit_mutation`): aborta | `55000` (trigger incompatível) |
| T29 | **Índice inválido ou com predicado divergente** | `invoice_payments_confirmed_uq` com `indisvalid = false` / `indisready = false`, ou predicado ≠ `status = 'confirmed'`: aborta | `55000` (índice incompatível) |
| T30 | **Segunda execução sem substituição/alteração desnecessária** | 2ª execução: comparar `oid`/definições dos objetos antes × depois — nada é recriado/substituído quando compatível | sem erro; definições idênticas |
| T31 | **Função com sobrecarga (assinatura ambígua)** | existindo `public.prevent_billing_audit_mutation()` **e** uma sobrecarga (ex.: `(... , integer)`): aborta — exige-se **exatamente uma** assinatura | `55000` (função incompatível) |
| T32 | **Função com corpo divergente** | `prevent_invoice_payment_delete()` existente com **mesmo** `proconfig`/linguagem, mas `prosrc` diferente (ex.: sem `errcode = '42501'`): aborta — o **corpo efetivo** é comparado | `55000` (função incompatível) |
| T33 | **Trigger com qualificação, args, constraint ou transição** | trigger de nome-alvo com `WHEN` (`tgqual`), `tgargs` não vazio, `tgconstraint <> 0` (associado a constraint) ou tabelas de transição: aborta | `55000` (trigger incompatível) |
| T34 | **Trigger ADICIONAL desconhecido em tabela protegida** | existindo trigger não previsto em `billing_audit_log`/`invoice_payments`: a migração aborta (não remove o desconhecido) | `55000` (`trigger ADICIONAL desconhecido`) |

**Registro:** para cada teste, anotar ambiente, comando, resultado esperado × obtido
e a limpeza/`ROLLBACK` aplicado. T19–T34 **somente** em ambiente isolado (testes
**DEPENDENTES DE AMBIENTE**).

### 3.1 Detalhamento dos testes estruturais (T19–T34)

- **T19 (objeto incompatível):** em ambiente isolado, criar um objeto com um nome-alvo
  mas definição divergente (ex.: `create table public.billing_settings(...)` com coluna
  ou tipo diferente) e rodar a migração. **Esperado:** `raise exception ... 55000` com
  o item enumerado; o objeto preexistente **permanece intacto** (nada é substituído).
- **T20 (trigger de pagamento):** criar `prevent_invoice_payment_delete` com `tgtype`
  divergente (ex.: `before update`) ou apontando para função de outro nome; rodar a
  migração. **Esperado:** aborto `55000`; trigger original preservado.
- **T21 (Migration 04):** simular divergência (ex.: `lifecycle_state` anulável, default
  diferente, constraint `not valid`, índice `indisvalid=false`/`indisready=false`,
  `profiles` como view). **Esperado:** aborto no bloco `0` (`55000`); **nenhuma**
  correção automática da Migration 04.
- **T22 (segunda execução):** após aplicação bem-sucedida, executar novamente o script
  idêntico. **Esperado:** conclusão sem erro; `create table/index if not exists` são
  no-op; a guarda do bloco `1` reconhece os objetos como **compatíveis** e permite a
  execução; nenhum objeto é criado, duplicado, substituído ou perdido, e nenhum dado
  é removido.

**Guardas reforçadas (T23–T34) — o que cada teste prova:**

- **T23 (coluna AUSENTE):** existindo uma tabela com nome-alvo e **faltando** uma
  coluna obrigatória, o bloco `1(b)` aponta `coluna <tb>.<col> AUSENTE` e aborta
  (`55000`). Prova que `CREATE TABLE IF NOT EXISTS` **não** é validação estrutural e
  que a migração **não** adiciona a coluna faltante em tabela preexistente.
- **T24 (constraint nome OK / tabela-colunas erradas):** com o nome existindo em
  **outra** tabela (`conrelid` divergente) ou com colunas de origem/destino trocadas,
  o bloco `1(d)` aborta. Prova que **não** se aceita correspondência apenas pelo nome.
- **T25 (CHECK divergente):** existindo o CHECK com o nome correto mas com definição
  diferente (ex.: `due_day between 1 and 28` em vez de `due_day = 15`), o bloco `1(d)`
  compara a definição efetiva normalizada e aborta (`55000`), mesmo `convalidated=true`.
- **T26 (função com `search_path` divergente ou configuração adicional):** existindo a
  função com `set search_path = public`, **sem** `proconfig`, ou com **configuração
  adicional** (ex.: `search_path=pg_catalog` **e** `search_path=public`), o bloco `1(f)`
  exige `proconfig` **igual a** `['search_path=pg_catalog']` e aborta. Prova que “conter
  qualquer `search_path` entre outras configurações” **não** basta (Fase 3.1.4).
- **T27 (trigger desabilitado):** existindo o trigger com `tgenabled = 'D'`, o bloco
  `1(g)` exige `tgenabled = 'O'` e aborta. Prova que trigger desabilitado é
  incompatível (não será “reativado” silenciosamente).
- **T28 (trigger → função de outro schema):** existindo o trigger apontando para
  função homônima de outro schema, o bloco `1(g)` exige `nspname='public'` **e**
  `proname` correspondente e aborta.
- **T29 (índice inválido/predicado divergente):** existindo o índice com
  `indisvalid=false`/`indisready=false`, colunas fora de ordem ou predicado ≠
  `status = 'confirmed'`, o bloco `1(e)` aborta. Prova que índice inválido ou
  estruturalmente divergente **não** é aceito.
- **T30 (segunda execução sem substituição):** após aplicação, capturar `oid` e
  `pg_get_*def`/`proconfig`/`tgenabled` de cada objeto; rodar novamente; repetir a
  captura. **Esperado:** `oid` e definições **idênticos** — nada foi recriado,
  substituído ou alterado (funções/triggers são criados por blocos guardados;
  tabelas/colunas/índices por `IF NOT EXISTS`). Complementa T22 (que foca em “sem
  erro/duplicidade”) explicitando a **ausência de substituição estrutural**.
- **T31 (função com sobrecarga):** existindo a assinatura homônima **e** uma
  sobrecarga (mesmo nome, outro arity), o bloco `1(f)` conta as assinaturas e exige
  exatamente `1` (`<> 1` aborta). Prova que ambiguidade/sobrecarga de função **não**
  é aceita (a migração não escolhe arbitrariamente qual manter).
- **T32 (função com corpo divergente):** existindo a função com assinatura,
  linguagem e `proconfig` corretos, mas com `prosrc` diferente (ex.: sem
  `using errcode = '42501'`), o bloco `1(f)` compara o **corpo efetivo** normalizado
  e aborta. Prova que a guarda **não** valida apenas assinatura/atributos: o corpo
  precisa corresponder à implementação prevista.
- **T33 (trigger com qualificação/args/constraint/transição):** existindo o trigger
  de nome-alvo com `WHEN` (`tgqual` não nulo), `tgargs` não vazio, `tgconstraint`
  ≠ 0 ou tabelas de transição, o bloco `1(g)` aborta. Prova que o trigger precisa
  ser **exatamente** o previsto (sem qualificações, argumentos, vínculos ou
  transições adicionais).
- **T34 (trigger ADICIONAL desconhecido):** existindo qualquer trigger não previsto
  em `billing_audit_log`/`invoice_payments` (ex.: trigger de auditoria genérico já
  instalado), o bloco `1(h)` aborta. Prova que a migração **não** convive com
  triggers desconhecidos nem os remove — exige revisão manual.

### 3.2 Operações expressamente proibidas nesta fase

- Executar qualquer DDL/DML no banco real.
- Aplicar a Migration 06 (ou 04/05).
- `VACUUM`, `ANALYZE`, `TRUNCATE`, `DROP` em produção.
- Alterar `package.json`, `vercel.json`, frontend, endpoints ou dependências.

---

## 4. PLANO DE ROLLBACK (§10)

> **Não executar rollback.** Documental; só se aplica mediante autorização expressa
> e após avaliação de perda de dados. **Não é procedimento rotineiro.**

### 4.1 Objetos criados pela Migration 06

1. `public.billing_settings`
2. `public.business_invoices`
3. `public.invoice_payments`
4. `public.business_payment_links` (inclui `business_payment_links_id_business_uq`)
5. `public.business_payment_sessions` (inclui FK composta `(link_id, business_id)`)
6. `public.billing_audit_log`
7. `public.billing_rate_limits`
8. Colunas em `public.businesses`: `billing_suspended_at`, `billing_suspension_reason`,
   `billing_prev_status`, `billing_prev_lifecycle_state`, `billing_prev_lifecycle_reason`
   (+ índice `businesses_billing_suspended_at_idx`)
9. Função `public.prevent_billing_audit_mutation()` + triggers
   `prevent_billing_audit_mutation` (BEFORE UPDATE/DELETE, ROW) e
   `prevent_billing_audit_truncate` (BEFORE TRUNCATE, STATEMENT)
10. Função `public.prevent_invoice_payment_delete()` + trigger
    `prevent_invoice_payment_delete` (BEFORE DELETE, ROW)
11. Privilégios: `REVOKE` de `PUBLIC/anon/authenticated` e `GRANT` DML a `service_role` (nas 7 tabelas)

> A Migration 06 **não** cria/altera/remove estruturas da Migration 04, 05,
> `businesses` (além das colunas acima) ou `profiles`.

### 4.2 Ordem inversa de remoção (dependências primeiro)

Roteiro comentado no final de [06_billing_module.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/migrations/06_billing_module.sql#L1105-L1127):

1. `drop trigger prevent_invoice_payment_delete` em `invoice_payments`;
2. `drop function prevent_invoice_payment_delete()`;
3. `drop trigger prevent_billing_audit_truncate` e `prevent_billing_audit_mutation` em `billing_audit_log`;
4. `drop function prevent_billing_audit_mutation()`;
5. `drop index businesses_billing_suspended_at_idx`;
6. `alter table businesses drop column` — ordem inversa das colunas;
7. `drop table billing_rate_limits`;
8. `drop table billing_audit_log`;
9. `drop table business_payment_sessions`;
10. `drop table business_payment_links`;
11. `drop table invoice_payments`;
12. `drop table business_invoices`;
13. `drop table billing_settings`.

**Dependências de ordem:** `invoice_payments` depende de `business_invoices` (FK composta)
→ remover **antes**. `business_payment_sessions` depende de `business_payment_links`
(FK composta) → remover **antes**.

### 4.3 Riscos de perda de dados

- **`billing_audit_log`:** append-only e **irrecuperável** após `DROP` — exportar antes.
- **`invoice_payments` / `business_invoices`:** histórico financeiro/liquidação — `DROP` elimina tudo.
- **Colunas `billing_*` em `businesses`:** `DROP COLUMN` apaga o estado anterior preservado
  (§3.1.0/§7.5), podendo **perder o estado pré-suspensão**.
- **`business_payment_links` / `_sessions`:** `DROP` invalida links ativos.

### 4.4 Condições em que o rollback NÃO deve ser executado

- Havendo qualquer fatura, pagamento, link ou auditoria real.
- Durante período de cobrança ativa (a partir de jan/2027).
- Sem backup/snapshot lógico recente e verificado.
- Sem autorização expressa registrada.

### 4.5 Necessidade de backup

Antes de aplicar **e** antes de eventual rollback: `pg_dump` do schema `public` +
snapshot do banco, guardado fora do repositório, com data/hora e responsável registrados.

---

## 5. RISCOS E PENDÊNCIAS (resumo)

| ID | Item | Situação |
|----|------|----------|
| R1 | Migration 04 não aplicada em produção | **BLOQUEANTE** — validar §0 antes de aplicar |
| R2 | Migrations 01–04 ausentes; só a 05 presente | Confirmar estado real do banco |
| R3 | Sem histórico em `supabase_migrations` | Validar por catálogo (este plano) |
| R4 | Comportamento transacional do SQL Editor do Supabase | **PENDÊNCIA** — confirmar antes da aplicação real (§3.7) |
| R5 | Interceptor 401 do frontend (`src/services/api.ts`) | Ajuste futuro nas rotas `/api/billing/*` (fase posterior) |
| R6 | Sem cron em `vercel.json` | Geração on-demand idempotente (§5.3); cron é pendência |
| R7 | Sem biblioteca de QR Code / PDF no `package.json` | Dependência futura (BR Code §3.6, exportação §12.4) |

> R5–R7 são de fases posteriores (código/endpoints), **fora** do escopo da Migration 06.

---

## 6. CHECKLIST DE VALIDAÇÃO (após aplicação, quando autorizada)

> **Classificação:** §0/§1 são **ESTÁTICAS** (catálogo, somente SELECT); §2 são
> **PÓS-APLICAÇÃO**; §3 (T1–T34) são **DEPENDENTES DE AMBIENTE** (escrita, ambiente
> isolado). Ver §1.0.

- [ ] §0 (ESTÁTICA) Migration 04 completa por **definição efetiva**: `businesses` e `profiles`
      `relkind='r'`; tipos, default efetivo, `convalidated`, coluna proprietária da
      constraint, `indisvalid` **e** `indisready`; índice `businesses_lifecycle_state_idx`
      com `indnkeyatts`/`indnatts`/`indclass`/`indcollation`/`indoption` verificados.
- [ ] 1.1 (ESTÁTICA) as 7 tabelas existem e são `relkind='r'`.
- [ ] 1.2 (ESTÁTICA) tipos/nulabilidade/defaults conferidos (DATE, integer, hash text).
- [ ] 1.3 (ESTÁTICA) PKs em todas as tabelas.
- [ ] 1.4 (ESTÁTICA) FKs e ações/atributos conferidos: `confdeltype` (`reversed_by`/`actor_id`
      = restrict), **`confupdtype='a'`**, **`confmatchtype='s'`**, **`condeferrable`/`condeferred`
      = false**, `convalidated=true`.
- [ ] 1.5 (ESTÁTICA) FK composta `(invoice_id, business_id)` presente e válida.
- [ ] 1.6 (ESTÁTICA) UNIQUEs (incl. `business_payment_links (id, business_id)`) + índice único parcial.
- [ ] 1.7 (ESTÁTICA) CHECKs **fixos** (2000; 15; 5; 21; status; competência mês 01..12; estorno consistente).
- [ ] 1.8 (ESTÁTICA) índices presentes (incl. parciais) com **estrutura efetiva**: método `btree`,
      `indnkeyatts`/`indnatts`, `indclass` (opclass default), `indcollation`, `indoption`,
      `indisvalid` **e** `indisready`, predicado efetivo dos 2 parciais.
- [ ] 1.9 (ESTÁTICA) RLS habilitada nas 7 tabelas.
- [ ] 1.10 (ESTÁTICA) sem policies; sem grants a `PUBLIC`/`anon`/`authenticated`; `service_role` com DML;
      funções com **1 assinatura (sem sobrecarga)**, `pronargs=0`, retorno `trigger`,
      **linguagem `plpgsql`**, SECURITY DEFINER, `proconfig` **igual a**
      `['search_path=pg_catalog']` (sem configuração adicional), corpo efetivo e sem execução pública.
- [ ] 1.11 (ESTÁTICA) colunas `billing_*` presentes.
- [ ] 1.12 (ESTÁTICA) Migration 05 intacta (`prevent_profile_role_escalation` ativo).
- [ ] 1.13 (ESTÁTICA) inventário por tipo de objeto classificado nas 4 situações (ausente-compatível/
      incompatível/não-compro-vável); inventário de triggers com **tabela proprietária,
      função (schema+nome), `tgtype`, `tgenabled`, `tgqual`, `tgargs`, `tgconstraint` e transição**;
      **nenhum trigger adicional desconhecido** nas tabelas protegidas; nenhum objeto substituído
      ou corrigido automaticamente.
- [ ] 2.1 (PÓS-APLICAÇÃO) integridade fatura↔empresa↔pagamento e sessão↔link.
- [ ] 2.2 (PÓS-APLICAÇÃO) **inventário completo de FKs** (todas as tabelas, incl. `business_payment_sessions`):
      nenhum CASCADE indevido em histórico financeiro (único cascade = link→sessões); `confupdtype`/
      `confmatchtype`/`condeferrable`/`condeferred` conferidos.
- [ ] 2.3 (PÓS-APLICAÇÃO) funções (1 assinatura, `plpgsql`, SECURITY DEFINER, `proconfig` exato, corpo)
      + 3 triggers (`tgtype` 27 / 34 / 11; `tgenabled='O'`; sem qualificação/args/constraint/transição).
- [ ] 3 (T1–T34) executados **somente** em ambiente isolado (DEPENDENTE DE AMBIENTE).

---

*Documento revisado na Fase 3.1.4. Reflete o SQL final: verificações **estáticas**
(§0/§1), **pós-aplicação** (§2) e **dependentes de ambiente** (§3, T1–T34) separadas
em §1.0. Nenhum SQL foi executado; nenhum banco foi tocado. A Migration 06 permanece
**sem autorização para aplicação**.*
