# TEM AKI NO BAIRRO — MÓDULO FINANCEIRO
## FASE 2.2 — Auditoria de Prontidão para a Migration 05 (READ-ONLY)

> **Tipo:** auditoria técnica de prontidão (pré-requisitos e dependências) para a futura migration
> do módulo financeiro.
> **Modo:** READ-ONLY. Nenhum SQL de escrita, nenhuma DDL/DML, nenhuma migration, nenhuma
> alteração de código/dependências/configuração e nenhum commit/push/deploy foram executados.
> **Base:** [ESPECIFICACAO_TECNICA_MODULO_FINANCEIRO.md](file:///c:/Projetos/Tem_Aki_no_Bairro/ESPECIFICACAO_TECNICA_MODULO_FINANCEIRO.md)
> (Fase 2.1, **aprovada** — a aprovação **não** autoriza implementar).
> **Documentos preservados:** [AUDITORIA_FASE_FINANCEIRA_1.md](file:///c:/Projetos/Tem_Aki_no_Bairro/AUDITORIA_FASE_FINANCEIRA_1.md),
> [AUDITORIA_MODULO_FINANCEIRO_FASE_1.md](file:///c:/Projetos/Tem_Aki_no_Bairro/AUDITORIA_MODULO_FINANCEIRO_FASE_1.md).

### 0. Mudança de cenário em relação à Fase 2.1 — leia primeiro

Na Fase 2.1 registrou-se que a integração Supabase estava **indisponível**. **Nesta fase (2.2) o MCP
do Supabase respondeu normalmente e foi usado em modo somente leitura.** Isso permitiu responder
**P1** e **P2** com evidência de produção em vez de “conforme repositório”.

Dois achados alteram premissas do plano:

1. **[CRÍTICO] A Migration 04 NÃO está aplicada em produção.** As colunas `lifecycle_state`,
   `lifecycle_updated_at`, `lifecycle_reason` (em `businesses`) e `status`/`lifecycle_*`/`closed_at`
   (em `profiles`) **não existem** no banco. Também não existem a constraint
   `businesses_lifecycle_state_check` nem o índice `businesses_lifecycle_state_idx`.
2. **[CRÍTICO] Já existe `05_admin_access_hardening.sql` no repositório.** A especificação (§15)
   chamou a nova migration de `05_billing_module.sql`; esse número **está ocupado**. A migration do
   financeiro deve ser **`06_billing_module.sql`**.

> O nome deste relatório (`AUDITORIA_PRONTIDAO_MIGRATION_05.md`) foi mantido exatamente como
> solicitado; internamente adota-se a numeração corrigida (**06**).

---

## A. Estado inicial e final do Git

| Item | Antes da auditoria | Depois da auditoria |
|---|---|---|
| Branch | `restore_main` | `restore_main` (inalterada) |
| HEAD | `1fdd22235d2f8d987f72976bbc1d87e1e8804acb` | `1fdd22235d2f8d987f72976bbc1d87e1e8804acb` (inalterado) |
| `git status --short` | (ver bloco abaixo) | acrescido **apenas** deste relatório |

`git status --short` **antes**:

```
 M twa/gradle.properties
?? AUDITORIA_FASE_FINANCEIRA_1.md
?? AUDITORIA_MODULO_FINANCEIRO_FASE_1.md
?? ESPECIFICACAO_TECNICA_MODULO_FINANCEIRO.md
?? releases/
```

`git status --short` **depois**: idêntico ao anterior, **mais** a linha
`?? AUDITORIA_PRONTIDAO_MIGRATION_05.md` (único artefato produzido nesta fase).

**Preservação confirmada:** `twa/gradle.properties`, `releases/`, os dois relatórios de auditoria
anteriores e a especificação aprovada **não foram alterados**. Nenhum comando destrutivo, de
reset, checkout amplo ou restauração foi executado. Foram observados eventos de *recycle bin* de
`.git/index.lock` (limpeza rotineira do git), sem impacto em arquivos do projeto.

---

## B. Matriz P1–P7

> **Legenda de classificação** (conforme a Fase 2.2):
> **[CONFIRMADA]** pré-requisito atendido / fato verificado positivo ·
> **[NÃO CONFIRMADA]** pré-requisito **não** atendido (verificação concluída, resultado negativo) ·
> **[BLOQUEADA POR FALTA DE ACESSO]** não foi possível verificar ·
> **[DEPENDENTE DE CONFIGURAÇÃO EXTERNA]** depende de painel/serviço fora do repositório ·
> **[DEPENDENTE DE DECISÃO FUTURA]** depende de decisão do responsável.

### Resumo

| # | Pendência (literal §21.3) | Classificação |
|---|---|---|
| P1 | Confirmar se a **migration 04** foi aplicada em produção | **[NÃO CONFIRMADA]** — ausente |
| P2 | Confirmar **colunas/estruturas** existentes no banco de produção | **[NÃO CONFIRMADA]** — colunas do módulo ausentes (base confirmada) |
| P3 | Confirmar **recursos e limites de Cron Jobs** do plano Vercel | **[DEPENDENTE DE CONFIGURAÇÃO EXTERNA]** |
| P4 | Definir e testar a **dependência de QR Code** | **[DEPENDENTE DE DECISÃO FUTURA]** |
| P5 | Verificar o **interceptor global de 401** no fluxo público | **[CONFIRMADA]** |
| P6 | Confirmar a **estratégia final de rate limiting** (parâmetros) | **[DEPENDENTE DE DECISÃO FUTURA]** |
| P7 | **Atualizar e revisar os documentos legais** antes do lançamento | **[DEPENDENTE DE DECISÃO FUTURA]** (divergência já confirmada) |

### Detalhamento

#### P1 — Migration 04 aplicada em produção? **[NÃO CONFIRMADA — ausente]**
- **Descrição original:** “Confirmar se a migration 04 foi aplicada em produção” (§8.3, §18.1).
- **O que precisava ser confirmado:** existência efetiva, em produção, de `businesses.lifecycle_state`
  / `lifecycle_updated_at` / `lifecycle_reason`, da constraint `businesses_lifecycle_state_check` e
  do índice `businesses_lifecycle_state_idx`; e de `profiles.status` e correlatos.
- **Fonte de evidência:** catálogo do PostgreSQL, via MCP do Supabase (**somente leitura**).
- **Procedimento:** consultas SELECT em `information_schema.columns`, `pg_constraint`, `pg_indexes`
  (bloco reproduzível em §C).
- **Resultado:** **verificação concluída — Migration 04 NÃO aplicada.** Nenhuma das colunas,
  constraint ou índice existe.
- **Evidência concreta:**
  - `information_schema.columns` de `businesses` **não retorna** `lifecycle_state`/
    `lifecycle_updated_at`/`lifecycle_reason`.
  - `pg_constraint` de `businesses`: apenas `businesses_pkey`, `businesses_status_check`
    (`status IN ('pending','active','inactive')`), `businesses_category_id_fkey`,
    `businesses_subcategory_id_fkey`, `businesses_user_id_fkey` — **sem**
    `businesses_lifecycle_state_check`.
  - `pg_indexes` de `businesses`: **sem** `businesses_lifecycle_state_idx`.
  - `information_schema.columns` de `profiles` = apenas `id`, `username`, `role`, `created_at`.
- **Limitação:** o histórico de migrations do banco está **vazio** e a tabela de histórico
  (`supabase_migrations.schema_migrations`) **nem existe** — as migrations foram aplicadas
  manualmente, então **não há registro de aplicação** para nenhuma migration. A conclusão apoia-se
  no **catálogo real**, não no histórico.
- **Impacto sobre a Migration 05/06:** a **suspensão financeira** (§3.1.0, §4.7, §7.4/§7.5) depende
  de `lifecycle_state`/`lifecycle_reason`. **Sem a Migration 04, a suspensão/reativação financeira
  não pode operar.** As demais tabelas do financeiro (settings, invoices, payments, links, sessions,
  audit, rate limits) **não** dependem da 04.
- **Próxima ação:** aplicar a **Migration 04** em produção **ou** reprojetar a suspensão para não
  depender de colunas inexistentes (decisão do responsável). Enquanto isso, a migration do financeiro
  deve ser concebida como **aditiva e independente da 04**, tratando a suspensão como etapa à parte.

#### P2 — Colunas/estruturas existentes no banco de produção **[NÃO CONFIRMADA — colunas do módulo ausentes; base confirmada]**
- **Descrição original:** “Confirmar colunas/estruturas existentes no banco de produção” (§8.3).
- **O que precisava ser confirmado:** quais tabelas/colunas existem de fato, para saber com o que a
  migration pode contar.
- **Fonte de evidência:** catálogo do PostgreSQL via MCP do Supabase (**somente leitura**).
- **Procedimento:** `list_tables`, `information_schema.columns` por tabela, `pg_policies`.
- **Resultado:** **estrutura-base confirmada**; porém **as colunas que o módulo financeiro pressupõe
  estão ausentes** (ver P1). Resumo do que existe hoje (schema `public`):
  - **15 tabelas:** `users`, `categories` (11), `subcategories` (25), `businesses` (123),
    `business_images`, `activity_logs`, `moderation_history`, `admins`, `SequelizeMeta`, `reviews`
    (15), `favorites`, `profiles` (2), `leads` (37), `business_events` (1111),
    `business_report_shares` (1).
  - `businesses`: 33 colunas; **`id` uuid** (default `extensions.uuid_generate_v4()`), `name`,
    `status` (`pending|active|inactive`, default `'pending'`), `user_id`, `created_at`/`updated_at`.
    **Todas as 123 linhas com `status='active'`.** **Sem** `lifecycle_*`.
  - `profiles`: **apenas** `id` (uuid, FK→`auth.users`), `username`, `role`
    (`user|admin`, default `'user'`), `created_at`. **1 admin + 1 user.** **Sem** `status`.
  - `business_report_shares` (padrão de link privado a ser espelhado): `id`, `business_id`,
    `token_hash`, `created_by`, `period_start`, `period_end`, `period_preset`, `granularity`,
    `selected_metrics` (jsonb), `expires_at`, `revoked_at`, `created_at`. **Confirma o padrão de
    guardar apenas o hash.**
  - **Extensões disponíveis:** `pgcrypto` 1.3 (`gen_random_uuid`, `digest`, `hmac`),
    `uuid-ossp` 1.1, `plpgsql`, `supabase_vault`, `pg_stat_statements`.
  - **RLS habilitada** em todas as tabelas. Em `businesses` há 2 policies de SELECT público. Em
    `business_report_shares` e `business_events` **não** há policies públicas (acesso só por
    `service_role`) — exatamente o padrão que o financeiro pede.
- **Limitação:** as migrations `01_leads_lifecycle`, `02_reviews_consent`, `03_business_events_retention`
  e `04_lifecycle_closure` **também não estão aplicadas** (verificado: `leads` sem
  `status`/`closed_at`/`anonymized_at`; `reviews` sem `author_public`/`consent_at`; **sem** as tabelas
  `business_event_daily`/`business_event_daily_consolidation`). Apenas a **`05_admin_access_hardening`**
  está presente (trigger `prevent_profile_role_escalation`, `tgenid='O'`).
- **Impacto sobre a Migration 05/06:** o núcleo do financeiro depende só de `businesses(id)` e
  `profiles(id)` — **confirmados presentes e compatíveis (uuid/PK)**. Nenhum impacto direto das
  migrations 01–03. O único impacto é via **P1** (suspensão).
- **Próxima ação:** tratar P1 como pré-requisito explícito da parte de suspensão; manter o restante
  da migration aditivo.

#### P3 — Recursos e limites de Cron Jobs do plano Vercel **[DEPENDENTE DE CONFIGURAÇÃO EXTERNA]**
- **Descrição original:** “Confirmar recursos e limites de Cron Jobs do plano Vercel” (§3.8, §5.6).
- **O que precisava ser confirmado:** se o plano Vercel do projeto dispõe de Cron Jobs e quais os
  limites (frequência mínima, nº de jobs).
- **Fonte de evidência:** [vercel.json](file:///c:/Projetos/Tem_Aki_no_Bairro/vercel.json),
  busca no repositório, `README`/[PROD_SETUP.md](file:///c:/Projetos/Tem_Aki_no_Bairro/PROD_SETUP.md).
- **Procedimento:** leitura de `vercel.json` e grep por `cron|schedule`.
- **Resultado:** o `vercel.json` **não declara `crons`**; **nenhuma** função agendada existe no
  repositório. O `README`/`PROD_SETUP` **não documentam** o plano da Vercel.
- **Evidência concreta:** `vercel.json` com `version`, `buildCommand`, `outputDirectory`, `framework`,
  `functions.api/[...path].ts.maxDuration=30`, `rewrites` (`/api/:path*` e fallback SPA) — **sem chave
  `crons`**. Busca por `cron/crons/schedule` só encontra a própria especificação.
- **Limitação:** o **plano/limites da conta Vercel** só são visíveis no painel; **não há acesso
  autorizado** nesta fase (e `.vercel` está no `.gitignore`). Portanto, **não se presume** suporte a
  cron.
- **Impacto sobre a Migration 05/06:** **nenhum** sobre o DDL. Afeta apenas a **rotina diária** de
  inadimplência — que pode operar por **acionamento manual protegido** (admin) sem cron.
- **Próxima ação:** responsável confirmar no painel Vercel (opcional). Recomenda-se manter a rotina
  diária acionável por endpoint protegido **até** a confirmação, sem bloquear a migration.

#### P4 — Dependência de QR Code **[DEPENDENTE DE DECISÃO FUTURA]**
- **Descrição original:** “Definir e testar a dependência de QR Code” (§3.6, §10.4, §19).
- **O que precisava ser confirmado:** qual biblioteca será usada (requisitos da D6, já aprovada).
- **Fonte de evidência:** [package.json](file:///c:/Projetos/Tem_Aki_no_Bairro/package.json).
- **Procedimento:** inspeção das dependências.
- **Resultado:** **não há** nenhuma lib de QR Code instalada. A **decisão da dependência continua
  pendente** (itens §19.1). Requisito funcional já aprovado: payload **BR Code/EMV** com **CRC16**.
- **Limitação:** não instalar bibliotecas nesta fase (restrição da Fase 2.2).
- **Impacto sobre a Migration 05/06:** **nenhum** — QR Code é responsabilidade de **frontend**
  (F8), não do banco.
- **Próxima ação:** avaliar candidatas (ver §G) e decidir/bater o martelo antes da fase F8.

#### P5 — Interceptor global de 401 no fluxo público **[CONFIRMADA]**
- **Descrição original:** “Verificar o interceptor global de 401 no fluxo público” (§9.5).
- **O que precisava ser confirmado:** se o interceptor do frontend redireciona a `/login` em 401 e se
  isso conflita com o fluxo público do financeiro.
- **Fonte de evidência:** [api.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/src/services/api.ts#L29-L45)
  e o padrão da rota pública existente em [api/[...path].ts](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts#L2976-L2998).
- **Procedimento:** leitura de código.
- **Resultado:** **o interceptor existe e é global.** Em qualquer resposta **401**, ele remove o
  token e faz `window.location.href = '/login'` (exceto se já estiver em `/login`).
  **Confirma-se o risco** apontado na §9.5.
- **Evidência concreta:** no interceptor de resposta há o bloco que, em `error.response?.status === 401`,
  limpa `tem-aki-token`/`tem-aki-user` e redireciona para `/login`. Já a rota pública de
  compartilhamento (`report-shares/public/:token`) responde com **404/410** (nunca 401).
- **Limitação:** não foi possível exercitar o fluxo em execução (sem implementação), mas o
  comportamento é determinístico pelo código.
- **Impacto sobre a Migration 05/06:** **nenhum** sobre o DDL. Afeta o **design do cliente** (§14.2):
  as rotas públicas devem responder **403/404/410/429** (não 401) e/ou usar **instância/fetch
  separada** sem o interceptor.
- **Próxima ação:** adotar o padrão já vigente (evitar 401 nas rotas públicas) + considerar instância
  dedicada para `/financeiro/public/*`.

#### P6 — Estratégia final de rate limiting (parâmetros) **[DEPENDENTE DE DECISÃO FUTURA]**
- **Descrição original:** “Confirmar a estratégia final de rate limiting (parâmetros)” (§13.6, §19).
- **O que precisava ser confirmado:** limite de tentativas, janela e duração do bloqueio.
- **Fonte de evidência:** especificação §3.7/§4.7.1; catálogo do banco (não há tabela de rate limit
  hoje; **extensões `pgcrypto`/`hmac` disponíveis** confirmadas).
- **Procedimento:** leitura da especificação + verificação de extensões.
- **Resultado:** a **arquitetura** está aprovada (tabela `billing_rate_limits`, incremento atômico,
  `key_hash = HMAC(segredo, ip+scope)`), mas os **parâmetros numéricos permanecem como decisão
  futura** (§19.3). A viabilidade técnica está **confirmada** (extensões presentes).
- **Limitação:** não criar tabelas nesta fase.
- **Impacto sobre a Migration 05/06:** a **tabela** entra na migration; apenas os **valores** ficam
  pendentes e **não** bloqueiam o DDL (podem ser valores default no código).
- **Próxima ação:** decidir os parâmetros antes da fase F7 (endpoint público).

#### P7 — Atualizar e revisar os documentos legais **[DEPENDENTE DE DECISÃO FUTURA — divergência confirmada]**
- **Descrição original:** “Atualizar e revisar os documentos legais antes do lançamento” (§3.11).
- **O que precisava ser confirmado:** divergências atuais nos documentos legais.
- **Fonte de evidência:** [legalDocuments.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/src/content/legalDocuments.ts).
- **Procedimento:** leitura dos trechos de mensalidade/vencimento/suspensão.
- **Resultado:** **divergências confirmadas** (o ajuste ainda **não** foi feito):
  - Valor: documentos dizem **“R$ 25,00 (vinte e cinco reais)”** — diverge do aprovado **R$ 20,00**.
  - Regra de primeiro vencimento de novos cadastros: o texto atual diz *“permanecem gratuitos até o
    próximo dia 15 seguinte à data do cadastro”* — **diverge** da decisão aprovada **D2** (cadastro
    no mês → **competência seguinte**).
  - Já **coerentes**: vencimento no dia 15, e suspensão da visibilidade **a partir do dia 21**;
    cobrança prevista a partir de **janeiro/2027** com primeiro vencimento em **15/01/2027**.
- **Limitação:** a Fase 2.2 **proíbe** alterar os documentos legais; o ajuste é **etapa separada**
  antes do lançamento (≤ 01/01/2027).
- **Impacto sobre a Migration 05/06:** **nenhum** sobre o DDL.
- **Próxima ação:** agendar a etapa jurídica (valor 25→20 e regra de primeiro vencimento) antes do
  go-live da cobrança.

---

## C. Migration 04 — quatro níveis de evidência

| Nível | Pergunta | Resultado |
|---|---|---|
| 1. **Presente no repositório** | O arquivo existe? | **SIM** — [04_lifecycle_closure.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/migrations/04_lifecycle_closure.sql) (aditivo: `add column if not exists`, constraint condicional, índice). |
| 2. **Registrada como aplicada** | Há registro de aplicação? | **NÃO** — o histórico de migrations do banco está **vazio** (`migrations: []`) e a tabela `supabase_migrations.schema_migrations` **não existe** (`to_regclass(...) → null`). As migrations do projeto são aplicadas manualmente. |
| 3. **Estrutura efetivamente existente** | As colunas/constraint/índice existem? | **NÃO** — ausentes `businesses.lifecycle_state`/`lifecycle_updated_at`/`lifecycle_reason`, `businesses_lifecycle_state_check`, `businesses_lifecycle_state_idx`, `profiles.status`. |
| 4. **Validada funcionalmente** | A feature de ciclo de vida opera? | **NÃO** — sem as colunas, o `PATCH /businesses/:id/lifecycle` responde com o caminho de “colunas ausentes” (o código detecta via `findMissingColumns` e devolve erro tratado). |

**Correlatos verificados (mesma linha):**

| Migration | Presente no repositório | Estrutura em produção |
|---|---|---|
| 01_leads_lifecycle | SIM | **AUSENTE** (`leads` sem `status`/`closed_at`/`anonymized_at`) |
| 02_reviews_consent | SIM | **AUSENTE** (`reviews` sem `author_public`/`consent_at`) |
| 03_business_events_retention | SIM | **AUSENTE** (sem `business_event_daily`/`business_event_daily_consolidation`) |
| 04_lifecycle_closure | SIM | **AUSENTE** |
| 05_admin_access_hardening | SIM | **PRESENTE** (trigger `prevent_profile_role_escalation` ativo; função `SECURITY DEFINER`) |

**Consequência de projeto:** o histórico/versionamento de migrations **não é confiável** para inferir
o estado do banco. **Toda** preparação da migration do financeiro deve ser precedida de novo
“catálogo instantâneo” e tratada como **aditiva e idempotente**.

### Bloco SQL de diagnóstico (somente SELECT — reproduzível, não executado como alteração)

> Estas consultas **já foram executadas em modo somente leitura** para produzir a evidência acima.
> Ficam registradas para **reexecução manual** pelo responsável (nenhum comando de escrita).

```sql
-- 1) Colunas de 'businesses' e 'profiles' (confirmar colunas da Migration 04)
select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name in ('businesses','profiles')
order by table_name, ordinal_position;

-- 2) Constraints de 'businesses'/'profiles' (confirmar businesses_lifecycle_state_check)
select conrelid::regclass::text as tabela, conname, contype, pg_get_constraintdef(oid) as definicao
from pg_constraint
where conrelid in ('public.businesses'::regclass, 'public.profiles'::regclass)
order by 1,2;

-- 3) Índices (confirmar businesses_lifecycle_state_idx)
select tablename, indexname, indexdef
from pg_indexes
where schemaname='public' and tablename in ('businesses','profiles')
order by tablename, indexname;

-- 4) Trigger de hardening (Migration 05) e função
select tgname, tgrelid::regclass::text as tabela, tgenabled
from pg_trigger where not tgisinternal and tgrelid='public.profiles'::regclass;

-- 5) Histórico de migrations (esperado: tabela inexistente / vazio)
select to_regclass('supabase_migrations.schema_migrations') as mig_table;

-- 6) Extensões disponíveis (para uuid/HMAC)
select extname, extversion from pg_extension order by extname;
```

---

## D. Vercel — recursos identificados e limitações

**Identificado no repositório:**
- [vercel.json](file:///c:/Projetos/Tem_Aki_no_Bairro/vercel.json): `framework: vite`, `buildCommand:
  npm run build`, `outputDirectory: dist`; função `api/[...path].ts` com **`maxDuration: 30`**;
  rewrites `/api/:path* → /api/[...path]` e fallback SPA.
- **Não há** `crons` nem qualquer função agendada.
- [PROD_SETUP.md](file:///c:/Projetos/Tem_Aki_no_Bairro/PROD_SETUP.md) e
  [README.md](file:///c:/Projetos/Tem_Aki_no_Bairro/README.md) documentam build/domínio/variáveis,
  **sem** mencionar plano ou Cron Jobs.

**Limitação de confirmação:** o plano/quota da conta Vercel só é visível no painel; `.vercel` está no
`.gitignore`. **Não se presume** suporte a cron → **P3 = DEPENDENTE DE CONFIGURAÇÃO EXTERNA**.

**Arquitetura recomendada para a rotina diária (não implementada nesta fase):**
1. **Geração de faturas sob demanda idempotente** — `POST /api/billing/invoices/generate`, com
   `INSERT ... ON CONFLICT (business_id, competence) DO NOTHING` (padrão já usado no projeto).
2. **Verificação diária de inadimplência** — núcleo **idempotente** (marca `overdue` e avalia
   suspensão a partir do dia 21), **separado** da geração.
3. **Suspender somente elegíveis** — apenas empresas cuja situação de suspensão seja **exclusiva**
   por inadimplência; nunca empresas já `deactivated`/`closed`.
4. **Evitar suspensão duplicada** — guarda idempotente (`billing_suspended_at IS NULL` + advisory
   lock por `business_id`) antes de agir.
5. **Registrar na trilha de auditoria** — cada ação em `billing_audit_log` (ator, entidade, motivo,
   data/hora).
6. **Não reativar automaticamente** — a reativação é **manual** (D1), orientada pelo estado anterior
   preservado.
- **Acionamento:** enquanto P3 não for confirmado, o núcleo deve ser chamável por **endpoint
  protegido (admin)** — mesmo núcleo que um cron futuro reutilizaria. **Sem** presumir cron.

---

## E. Segurança — links e sessões privadas

| Controle (§9/§13) | Situação atual no projeto | Avaliação |
|---|---|---|
| Geração de token (≥256 bits) | **Já existe** — `generateShareToken()` = `randomBytes(32).toString('base64url')` | Reutilizável |
| Hash do token | **Já existe** — `hashShareToken()` = SHA-256 hex | Reutilizável |
| Armazenamento só do hash | **Padrão existente** — `business_report_shares.token_hash`; tabela sem policy pública | Reutilizável |
| Troca de token por sessão | **Não existe** em rota pública hoje (a rota atual só lê o hash e devolve dados) | **A implementar** (F7) |
| Cookie `HttpOnly/Secure/SameSite` | **Não há** cookie de sessão público | **A implementar** |
| Inatividade 30 min / máx. 30 dias | **Não existe** | **A implementar** (`last_seen_at`/`abs_expires_at`) |
| Revogação (link invalida sessões) | `revoked_at` existe no link de relatório; **sem** sessões | **A implementar** |
| CSRF / `Origin` / `Sec-Fetch-*` | **Não existe** | **A implementar** |
| IDOR / isolamento por `business_id` no servidor | **Padrão vigente**: o servidor deriva do contexto, nunca do cliente | A replicar |
| Cabeçalhos `no-store`/`no-referrer`/`noindex` | **Não aplicados** às rotas públicas atuais | **A implementar** |
| Token fora de `localStorage/sessionStorage` | **Não há** token público no storage hoje; o admin usa `tem-aki-token` (privado) | A replicar no público |
| Interceptor de 401 | **Global** e redireciona a `/login` | **Risco confirmado (P5)** |

**Incompatibilidades com o que já existe:**
- **Interceptor de 401** (§9.5): conflita com o fluxo público → usar **403/404/410/429** e/ou instância
  dedicada (padrão já usado por `report-shares/public/:token`).
- **Autenticação administrativa** (`requireAuth`/`requireRole(['admin'])`): as rotas públicas do
  financeiro **não** podem passar por ela.
- **`api.ts` anexa `Authorization` se houver token**: no fluxo público o cookie de sessão é a
  credencial; convém **não** enviar bearer.
- **Não presumir controles existentes**: sessão/CSRF/rate limit são **novos**.

---

## F. Banco de dados — integridade e dependências

Revisão das tabelas propostas (§4) contra o modelo real:

| Tabela | Depende de | Situação | Observações de integridade |
|---|---|---|---|
| `billing_settings` | `profiles(id)` | Base **OK** | Singleton (PK fixa + CHECK); `CHECK amount_cents=2000`; `pix_key` só em área autorizada. |
| `business_invoices` | `businesses(id)` | Base **OK** | `UNIQUE (business_id, competence)` **+** `UNIQUE (id, business_id)` (alvo da FK composta); `due_date DATE`; `on delete restrict`. |
| `invoice_payments` | `business_invoices(id,business_id)`, `businesses(id)`, `profiles(id)` | Base **OK** | **FK composta** garante pagamento↔fatura↔empresa; **índice único parcial** `UNIQUE (invoice_id) WHERE status='confirmed'`; `credit_date DATE`; `confirmed_at` gerado no servidor. |
| `business_payment_links` | `businesses(id)`, `profiles(id)` | Base **OK** | Espelha `business_report_shares`; `UNIQUE (token_hash)`; só hash. |
| `business_payment_sessions` | `business_payment_links(id)`, `businesses(id)` | Base **OK** | `UNIQUE (session_hash)`; `on delete cascade` do link; `ip_hash`/`ua_hash` sem PII. |
| `billing_audit_log` | `profiles(id)` (nullable) | Base **OK** | Append-only; `before/after` sem segredos. |
| `billing_rate_limits` | — | Base **OK** | `UNIQUE (key_hash, scope)`; incremento atômico. |
| Colunas `billing_*` em `businesses` (§4.7) | **`lifecycle_state`/`lifecycle_reason`** | **[PENDÊNCIA P1]** | Sem a Migration 04, as colunas “anterior” não têm origem confiável. |

**Riscos identificados:**
1. **Duplicidade de fatura** — mitigada por `UNIQUE (business_id, competence)` + `ON CONFLICT`.
2. **Inconsistência pagamento↔empresa** — mitigada pela **FK composta** (`UNIQUE (id,business_id)` na
   fatura + FK `(invoice_id,business_id)` no pagamento). Requer que `business_invoices.id` seja PK e
   que a chave composta exista **antes** da FK em `invoice_payments` (ordem de criação).
3. **Dupla quitação** — mitigada pelo **índice único parcial** + `pg_advisory_xact_lock` por
   `invoice_id` + guarda `WHERE status <> 'paid'`.
4. **Perda de histórico** — mitigada por `on delete restrict` nos FKs de histórico e por correção via
   `canceled`/`reversed` (sem `DELETE`).
5. **Suspensão sobre estado inexistente** — risco real enquanto **P1** não for resolvido.

---

## G. Pix — avaliação técnica (sem instalar bibliotecas)

**Estado atual:** [package.json](file:///c:/Projetos/Tem_Aki_no_Bairro/package.json) **não** contém
biblioteca de QR Code. Requisito aprovado (D6): QR **BR Code/EMV** com **CRC16**, leve, client-side.

**Duas responsabilidades distintas (não confundir):**
1. **Construção/validação do payload Pix (BR Code/EMV)** — montar TLV (Payload Format Indicator,
   Merchant Account Information com a chave, Merchant Name, Merchant City, Amount, txid) e calcular
   **CRC16-CCITT (0x1021)**. **Não** depende de lib de QR; é lógica própria e **testável** (§16.9).
2. **Renderização visual do QR Code** — desenhar o payload em imagem/canvas. Qualquer gerador de QR
   serve; **ele não implementa o Pix**.

**Critérios de avaliação de bibliotecas de renderização (candidatas de mercado, sem instalar):**
- Compatibilidade React 19 + TypeScript, manutenção ativa, licença permissiva (MIT/ISC),
  tamanho de bundle e suporte a render no navegador.

| Candidata (avaliação) | Perfil | Pontos de atenção |
|---|---|---|
| `react-qr-code` | Componente React SVG, leve, MIT | Só renderiza; payload/CRC16 são nossos |
| `qrcode.react` | Componente React (canvas/SVG), popular, MIT | Idem |
| `qrcode` | Biblioteca base (canvas/svg/data URL), MIT | Sem componente React; mais flexível |

**Recomendação (a decidir na fase F8, P4):** manter **construção/validação do payload** como
**código próprio testável** (garante BR Code/EMV + CRC16) e escolher **uma** biblioteca **leve e
mantida** apenas para **renderizar** o QR. **Nada será instalado nesta fase.**

---

## H. Plano preliminar da Migration 05 (numeração corrigida → **06**)

> **Não** gerar arquivo de migration executável nesta fase. Apenas plano.

0. **Renumerar:** criar **`supabase/migrations/06_billing_module.sql`** (o número **05 já está
   ocupado** por `05_admin_access_hardening.sql`). Manter o padrão aditivo/idempotente da 04/05
   (`create table if not exists`, `add column if not exists`, `create index if not exists`,
   `DO $$ ... if not exists ... $$`).
1. **Ordem sugerida de criação:**
   1. `billing_settings`;
   2. `business_invoices` (**com** `UNIQUE (id,business_id)` — alvo da FK composta);
   3. `invoice_payments` (**FK composta** para `business_invoices(id,business_id)`);
   4. `business_payment_links`;
   5. `business_payment_sessions` (FK `on delete cascade` do link);
   6. `billing_audit_log`;
   7. `billing_rate_limits`;
   8. colunas `billing_*` em `businesses` — **somente se P1 resolvido** (ver dependência abaixo).
2. **Dependências de estruturas preexistentes:**
   - `businesses(id)` uuid **OK**; `profiles(id)` uuid **OK**; extensões `pgcrypto`/`uuid-ossp` **OK**.
   - **[BLOQUEIO PARCIAL]** colunas `lifecycle_state`/`lifecycle_reason` (§4.7) **ausentes (P1)** →
     as colunas `billing_prev_lifecycle_state`/`billing_prev_lifecycle_reason` **não têm origem**
     até a Migration 04 ser aplicada. Alternativas: (a) aplicar a 04 antes; (b) criar uma tabela
     dedicada `business_billing_holds` independente de `lifecycle_*` (decisão futura §19.2).
3. **Constraints e índices necessários:** os de §4.1–§4.7.1 (destacando `UNIQUE (business_id,
   competence)`, `UNIQUE (id,business_id)`, FK composta, índice único parcial
   `UNIQUE (invoice_id) WHERE status='confirmed'`, `UNIQUE (token_hash)`, `UNIQUE (session_hash)`,
   `UNIQUE (key_hash, scope)`, `CHECK` de valor/status/competência, `due_date DATE`, `credit_date
   DATE`).
4. **Relacionamentos:** conforme §4.8; FKs de histórico com `on delete restrict`; apenas sessões com
   `on delete cascade` do link.
5. **Políticas e privilégios:** **RLS habilitada** em todas as tabelas novas, **sem policies
   públicas** (padrão `business_report_shares`); acesso exclusivo pelo backend.
6. **RLS × `service_role`:** o backend usa `getSupabaseAdmin()` (`service_role`), que **ignora RLS**;
   portanto **não** criar policies que dependam do cliente — o isolamento é garantido no servidor
   (`business_id` derivado da sessão, nunca do navegador).
7. **Estratégia de rollback:** incluir bloco de reversão **comentado** (padrão da 04/05): `drop table
   if exists` na **ordem inversa** das FKs e `drop column if exists` das colunas `billing_*`; exigir
   **dump lógico + snapshot** antes de aplicar.
8. **Validação pós-aplicação (read-only):** reconferir colunas/constraints/índices criados via
   `information_schema`/`pg_constraint`/`pg_indexes`; reaplicar a migration (idempotência); rodar os
   testes de §16 (UQ de competência, FK composta, índice parcial, CRC16 — este último em código).
9. **Riscos de compatibilidade com o banco atual:**
   - **Estado real ≠ repositório** (migrations 01–04 ausentes) → validar sempre pelo catálogo.
   - **Colisão de numeração** (05 ocupado) → uso de **06**.
   - **Tipo de `businesses.id`** = `uuid` (ok) — conferir coerência das FKs.
   - **Divergência de valor legal (R$25→R$20)** não afeta DDL, mas afeta UX/jurídico.
   - **Suspensão** depende de P1 → planejar a etapa de suspensão **depois** de resolver P1.

---

## I. Parecer final

### **APTO COM RESSALVAS**

A **preparação documental** da migration do módulo financeiro **pode avançar**, mas há pendências que
**não impedem o planejamento** e **precisam ser resolvidas antes da aplicação**.

**Fundamentação:**
- **Favorável:** toda a base de que o **núcleo** do financeiro precisa está **confirmada em produção**
  (`businesses(id)` uuid, `profiles(id)` uuid, extensões `pgcrypto`/`uuid-ossp`, RLS, padrão de link
  privado com hash). O modelo (§4) é **aditivo**, sem dependência das migrations 01–03, e foi
  validado quanto a integridade (UQ, FK composta, índice parcial, `restrict`).
- **Ressalvas (bloqueiam a *aplicação*, não a *preparação*):**
  1. **[R1 — numeração]** A migration deve ser **`06_billing_module.sql`** (o **05 já existe**).
  2. **[R2 — P1/Migration 04]** A **suspensão/reativação financeira depende de `lifecycle_state`/
     `lifecycle_reason`, que NÃO existem em produção.** Resolver **antes** da parte de suspensão:
     aplicar a Migration 04 **ou** adotar `business_billing_holds` independente.
  3. **[R3 — processo de migrations]** O histórico está vazio e **01–04 não estão aplicadas**. Toda
     aplicação deve ser precedida de **catálogo instantâneo** e de **backup/snapshot**.
  4. **[R4 — P5 interceptor 401]** Design do cliente público deve **evitar 401** (usar 403/404/410/429)
     e/ou instância dedicada.
  5. **[R5 — P3/P4/P6/P7]** Cron (externa), QR (decisão futura), parâmetros de rate limit
     (decisão futura) e documentos legais (etapa separada) seguem abertos — **não bloqueiam o DDL**.
- **Não se aplica “NÃO APTO”:** as ressalvas afetam a **aplicação** e etapas específicas, não a
  **preparação documental**.
- **Não se aplica “APTO PARA PREPARAR”:** há pré-requisitos **não confirmados** (P1/P2 negativos),
  então **não** se pode afirmar que “todos os pré-requisitos estão confirmados”.

> **Importante:** este parecer refere-se à **aptidão para preparar** a migration. Ele **não** é
> autorização para **executá-la**. A execução exige **nova autorização expressa** do responsável.

---

## Encerramento da Fase 2.2

- **Fase 3 NÃO iniciada.**
- **Nenhuma** migration criada (nem executável).
- **Nenhum** SQL de escrita; **nenhum** DDL/DML; **nenhuma** alteração no Supabase (apenas SELECT
  de leitura pelo MCP).
- **Nenhuma** alteração de código, dependência ou configuração.
- **Nenhum** commit, push ou deploy.
- **Único artefato produzido:** este relatório.

**FIM DA FASE 2.2.** Aguardando **aprovação expressa** do responsável. A próxima autorização deve
ser discutida separadamente, após a análise das evidências (especialmente R1/R2).
