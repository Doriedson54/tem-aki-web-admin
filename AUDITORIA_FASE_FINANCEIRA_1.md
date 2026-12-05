# TEM AKI NO BAIRRO — FASE FINANCEIRA 1
## Auditoria técnica e planejamento do módulo de mensalidades

> **Natureza desta entrega:** exclusivamente auditoria, investigação e planejamento.
> Nenhum arquivo do projeto foi alterado, nenhum SQL de escrita foi executado no banco,
> nenhuma migration foi aplicada e não houve commit, push ou deploy.
> O único artefato produzido é **este relatório** (novo arquivo, não rastreado pelo Git).
>
> **Limitação relevante:** a conexão MCP do Supabase ("Supabase Tem Aki") **não estava
> operacional nesta sessão** (`getProject`/`listTables` retornaram "command not found").
> Portanto, a descrição do banco baseia-se nos scripts de migration versionados no
> repositório e no histórico de auditorias anteriores, **sem validação ao vivo** neste
> momento. Toda afirmação sobre o banco está marcada como "conforme repositório/auditoria".

---

## A. ESTADO INICIAL (capturado em 02/12/2026)

| Item | Valor |
|---|---|
| Diretório do projeto | `C:\Projetos\Tem_Aki_no_Bairro` |
| Repositório remoto (origin) | `git@github.com:Doriedson54/tem-aki-web-admin.git` |
| Branch atual | `restore_main` |
| HEAD | `1fdd22235d2f8d987f72976bbc1d87e1e8804acb` |
| Último commit | `1fdd222 fix: corrige resolução do papel administrativo no login` |
| Sincronia | `restore_main` está **up to date** com `origin/restore_main` |

**`git status`**
```
On branch restore_main
Your branch is up to date with 'origin/restore_main'.

Changes not staged for commit:
        modified:   twa/gradle.properties

Untracked files:
        releases/
```

**Alterações locais preservadas (intocadas):**
- [twa/gradle.properties](file:///c:/Projetos/Tem_Aki_no_Bairro/twa/gradle.properties) — modificado localmente (não commitado).
- `releases/` — diretório não rastreado (não commitado).

Nenhum `reset`, `clean`, `checkout` destrutivo, troca de branch, commit, push ou deploy foi executado.

---

## B. ARQUITETURA EXISTENTE

### B.1 Frontend
- **Stack:** React 19.2 + TypeScript 5.9 + Vite 7 (SPA), Tailwind CSS 3/4, React Router 7.
  - Fonte: [package.json](file:///c:/Projetos/Tem_Aki_no_Bairro/package.json).
- **Três cascas de layout:**
  - `MainLayout` (site): [MainLayout.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/layouts/MainLayout.tsx)
  - `UserAppLayout` (PWA/mobile, rotas `/app/*`)
  - `AdminLayout` (painel admin): [AdminLayout.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/layouts/AdminLayout.tsx)
- **Menu admin atual** (em [AdminLayout.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/layouts/AdminLayout.tsx)): Dashboard, Estatísticas, Negócios, Categorias, Subcategorias, Avaliações. **Não há item financeiro.**
- **Rotas protegidas:** via `PrivateRoute` ([PrivateRoute.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/components/PrivateRoute.tsx)). O `/admin` é protegido com `role="admin"` ([App.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/App.tsx)).
- **Comunicação com backend:** instância axios única em [api.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/src/services/api.ts); token em `localStorage['tem-aki-token']`, injetado como `Authorization: Bearer`. O frontend **não usa `supabase-js`** — todo acesso a dados é mediado pela API.

### B.2 Backend
- **Modelo:** função serverless única (Vercel) que atua como **dispatcher** de rotas:
  [api/[...path].ts](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts) (~3.900 linhas), reescrita por [vercel.json](file:///c:/Projetos/Tem_Aki_no_Bairro/vercel.json) (`/api/:path*` → `/api/[...path]`).
- **Mapa de recursos do dispatcher** (roteamento por `resource/a/b`):
  `health`, `auth` (login, logout, verify, refresh, register, bootstrap-admin, profile, account), `categories` (+`standardize`), `subcategories`, `businesses` (CRUD, `geocode/resolve`, `geocode/batch`, `category/:id`, `subcategory/:id`, `search`, `:id/lifecycle`), `dashboard/recent`, `statistics` (overview, businesses, business/:id), `report-shares` (+`public/:token`), `favorites` (+`check`), `leads`, `business-events` (+`aggregate`, `purge`), `upload/image`, `reviews`, `business-images`.
- **Helpers compartilhados:** [server/auth.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/auth.ts), [server/supabase.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/supabase.ts), [server/http.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/http.ts), [server/statistics.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/statistics.ts), [server/search.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/search.ts).
- **Acesso ao banco:** exclusivamente `service_role` via `getSupabaseAdmin()` ([supabase.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/supabase.ts)); o `anon` é usado só no fluxo de autenticação.

### B.3 Banco de dados (conforme repositório/auditoria)
- Supabase/PostgreSQL. Schemas versionados: [supabase/01_schema.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/01_schema.sql), [02_storage.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/02_storage.sql), [03_admin_user.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/03_admin_user.sql) e migrações em [supabase/migrations](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/migrations) + scripts na raiz (`migration_*.sql`).
- **Tabelas (schema `public`):** `profiles`, `categories`, `subcategories`, `businesses`, `leads`, `favorites`, `reviews`, `business_events`, `business_event_daily`, `business_event_daily_consolidation`, `business_report_shares` e `business_images` (referenciada no código).
- **RLS:** leitura pública para `categories`, `subcategories`, `businesses`; `favorites`/`profiles` por `auth.uid()`. `leads`, `business_events`, `business_report_shares`, `business_event_daily*` sem policies públicas (só `service_role`).
- **Divergência conhecida (produção):** `profiles` em produção contém apenas `id, username, role, created_at` — a migração `04_lifecycle_closure.sql` (que adiciona `status`/lifecycle) **não foi aplicada**. Efeito colateral já tratado no login por fallback.
- **Funções da `03_business_events_retention.sql`** (agregação/expurgo, com `pg_advisory_xact_lock`) não foram localizadas em produção em auditoria anterior (Fase 2.7C).

### B.4 Autenticação e autorização
- **Decisão de `admin` 100% server-side:** `resolveEffectiveRole()` só concede `admin` ao e-mail autorizado (`ADMIN_EMAIL`, padrão `dsdodo18@hotmail.com`) — [auth.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/auth.ts#L46-L50).
- `requireAuth` / `requireAuthFromToken` / `requireRole` isolam rotas por papel.
- **Versionamento de sessão:** `SESSION_VERSION = 2` ([session.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/src/contexts/session.ts)) invalida sessões antigas com papel incorreto.
- **Papéis no frontend:** `admin | operador | user` ([AuthContext.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/contexts/AuthContext.tsx)); na prática apenas `admin` e `user` têm efeito.

### B.5 Relação usuário ↔ empresa — **LACUNA CENTRAL**
Confirmado por leitura de código (frontend, backend e schema):
- **NÃO existe vínculo entre usuário responsável e empresa.**
  - A tabela `businesses` **não tem** `owner_id`/`user_id`/`profile_id`.
  - O tipo `Business` ([types/index.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/src/types/index.ts)) não possui campo de proprietário.
  - `GET /api/businesses` retorna **todos** os negócios ativos a qualquer usuário autenticado ([api/[...path].ts#L2311-L2350](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts#L2311-L2350)).
  - [OwnerDashboard.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/pages/OwnerDashboard.tsx) (rota `/owner/dashboard`, "Meus Negócios") chama `GET /businesses?limit=50` **sem filtrar por responsável** — hoje exibe negócios de terceiros.
- **Consequência:** o requisito "o responsável será identificado por meio do relacionamento já existente" **não pode ser atendido** porque esse relacionamento **não existe**. Este é o principal bloqueador técnico do módulo financeiro (ver item D e Fase F1 do item J).

---

## C. ESTRUTURAS QUE PODEM SER REUTILIZADAS

**Backend / padrões**
- Dispatcher único `api/[...path].ts` → adicionar recursos `finance`, `payments`, `webhooks`/`payment-events` sem criar camada paralela.
- Padrão de **webhook público** já existe: `leads` (POST público) e `business-events` (POST) não exigem autenticação. Um endpoint de webhook de provedor pode seguir o mesmo molde.
- `requireAuth` + `requireRole(['admin'])` para rotas administrativas financeiras.
- `getSupabaseAdmin()` (service_role) para toda escrita financeira.
- Padrões existentes de **idempotência e integridade**: `isMissingColumnError`, `findMissingColumns`, `normalizeSupabaseError`, e RPC idempotente com `ON CONFLICT` + `pg_advisory_xact_lock` (M3) — reaproveitáveis como referência de estilo.
- Padrão de **lifecycle** de empresa ([businesses/:id/lifecycle](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts#L2490-L2534)): `active/suspended/deactivated/closed` + `reason`. Serve de base para suspensão por inadimplência (sem apagar dados).

**Frontend**
- `AdminLayout` com `navItems` → basta acrescentar itens financeiros.
- Padrão de páginas admin ([src/pages/admin](file:///c:/Projetos/Tem_Aki_no_Bairro/src/pages/admin)).
- `OwnerDashboard` → ponto natural para a "Visão geral do associado".
- Componentes de UI reutilizáveis: [Button](file:///c:/Projetos/Tem_Aki_no_Bairro/src/components/ui/Button.tsx), [Card](file:///c:/Projetos/Tem_Aki_no_Bairro/src/components/ui/Card.tsx), [Input](file:///c:/Projetos/Tem_Aki_no_Bairro/src/components/ui/Input.tsx), tokens em [design-tokens.css](file:///c:/Projetos/Tem_Aki_no_Bairro/src/styles/design-tokens.css).
- Compartilhamento por WhatsApp já é padrão do produto (botões de contato) → reaproveitar para comprovantes.

**Dados**
- `profiles` (papel/identidade) e `auth.users` → base para o pagador.
- `businesses` (id = referência fundamental da obrigação).
- `business_events`/`business_event_daily`/consolidação → **modelo de referência** para log de eventos e retenção; pode inspirar a trilha de auditoria financeira e o log de webhooks.

---

## D. LACUNAS IDENTIFICADAS

| # | Situação | Existe? | Observação |
|---|---|---|---|
| 1 | Vínculo responsável ↔ empresa | **NÃO** | Bloqueador central (item B.5). |
| 2 | Tabelas financeiras (mensalidade, pagamento, assinatura) | **NÃO** | Nada em `public`. |
| 3 | Integração com provedor de pagamento | **NÃO** | Nenhum SDK/segredo/chamada. |
| 4 | Endpoint de webhook de pagamento | **NÃO** | Padrão de POST público existe (reaproveitável). |
| 5 | Trilha de auditoria genérica | **NÃO** | Só há eventos de métrica (`business_events`). Ações admin (banir, expurgar) não geram log de auditoria dedicado. |
| 6 | Comprovantes/recibos | **NÃO** | — |
| 7 | Notificações (e-mail/WhatsApp) ativas | **NÃO** | Contato é manual via WhatsApp; sem disparo automático. |
| 8 | Rotas/área financeira no frontend | **NÃO** | Owner e Admin. |
| 9 | Termos/Privacidade alinhados ao novo modelo | **PARCIAL** | Já preveem cobrança, mas com **valor e regras divergentes** (ver item H e item K). |
| 10 | Testes automatizados de backend | **PARCIAL** | Só há teste de idempotência de eventos ([03_business_events_idempotency.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/tests/03_business_events_idempotency.sql)). |
| 11 | Migração 04 (lifecycle/status de `profiles`) aplicada em produção | **NÃO** | Necessária para suspensão/estado. |
| 12 | Multibairro (`business_neighborhoods`/`municipalities`) | **NÃO** | Aprovado em planejamento (Fase 2), ainda não migrado. |

**O que precisa ser adaptado:** `OwnerDashboard` e `GET /businesses` (hoje sem escopo de responsável); `AdminLayout` (novo menu); documentação legal.
**O que realmente precisa ser criado:** vínculo responsável↔empresa, modelo financeiro, integração com provedor, webhook, área do associado, painel financeiro admin, trilha de auditoria financeira.

---

## E. PROPOSTA DO MÓDULO FINANCEIRO

> Princípio central: **o `business_id` é a referência fundamental da obrigação**; a
> mensalidade de uma empresa nunca quita/substitui a de outra; o histórico é
> imutável e preservado mesmo que responsável/empresa mudem.

### E.1 Pré-requisito — vínculo responsável ↔ empresa
- Criar tabela **`business_owners`** (`business_id` → `businesses.id`, `user_id` → `profiles.id`/`auth.users.id`), com:
  - `role` (ex.: `primary`/`billing`), `created_at`, chave única `(business_id, user_id)`.
  - Justificativa N:M: um responsável pode ter várias empresas e (no futuro) uma empresa pode ter mais de um contato.
- Alternativa mais simples (1:1): coluna `businesses.owner_id`. Preferível N:M por já contemplar o requisito "um responsável com várias empresas".
- **Backfill:** exigirá definição de regra (não há dado de vínculo hoje). Ver item K.

### E.2 Modelo de dados proposto (a criar — NÃO criar agora)

1. **`billing_contracts`** — configuração financeira por empresa (1 por empresa).
   - Finalidade: guardar modalidade (manual/recorrente), dia de vencimento, valor vigente (R$ 20,00), estado.
   - Relação: `business_id` (único) → `businesses`.
   - Campos: `id`, `business_id`, `amount_cents` (2000), `due_day`, `payment_mode` (`manual`|`recurring`), `status`, `created_at`, `updated_at`.
   - Integridade: `business_id` único; FKs; valor em centavos (inteiro).

2. **`billing_invoices`** — mensalidade por empresa e competência.
   - Finalidade: a obrigação mensal de cada empresa.
   - Campos: `id`, `business_id`, `competence` (`YYYY-MM`), `amount_cents`, `due_date`, `status` (`open|paid|overdue|canceled|exempt`), `paid_at`, `created_at`, `updated_at`.
   - Duplicidade: **único `(business_id, competence)`**.
   - Histórico: nunca reaproveitar/editar valor pago; correções via eventos/adjustments.

3. **`billing_payments`** — tentativas/transações de pagamento.
   - Campos: `id`, `invoice_id`, `provider`, `provider_payment_id` (único p/ idempotência), `method` (`pix|credit|debit`), `amount_cents`, `fee_cents`, `net_cents`, `status` (`pending|confirmed|refused|refunded|charged_back`), `confirmed_at`, `raw_status`, `created_at`.
   - Duplicidade: **único `(provider, provider_payment_id)`**.
   - Integridade: valor pago imutável; alterações de estado registradas em evento.

4. **`billing_subscriptions`** (autorização de recorrência).
   - Campos: `id`, `business_id`, `provider`, `provider_subscription_id` (único), `method` (`credit`|`pix_automatic`), `status` (`active|canceled|expired`), `authorized_at`, `canceled_at`.
   - Regra: recorrência só ativa com autorização válida; cancelamento pelo associado não impede pagamento manual.

5. **`billing_provider_events`** (log de webhooks) — **idempotência**.
   - Campos: `id`, `provider`, `provider_event_id` (único), `event_type`, `payload` (jsonb), `processed_at`, `created_at`.
   - Duplicidade: **único `(provider, provider_event_id)`** — webhook repetido é reconhecido e ignorado (at-least-once).

6. **`billing_receipts`** — comprovantes.
   - Campos: `id`, `payment_id`, `invoice_id`, `token`/`hash`, `pdf_url`/`storage_path`, `issued_at`.
   - Acesso: leitura restrita ao responsável da empresa + admin.

7. **`billing_adjustments`** — baixa manual, isenção, estorno, correção (com autor).
   - Campos: `id`, `invoice_id`, `type`, `amount_cents`, `reason`, `actor_id`, `created_at`.

8. **`billing_audit_log`** — trilha de auditoria financeira (ações administrativas).
   - Campos: `id`, `entity` (`invoice|payment|contract|subscription`), `entity_id`, `action`, `actor_id`, `before` (jsonb), `after` (jsonb), `reason`, `created_at`.
   - Motivo: hoje **não há** trilha de auditoria genérica (item D#5).

**Índices/restrições transversais:** FKs com `on delete restrict` no financeiro (não cascatear exclusão de empresa sobre histórico); índices em `business_id`, `status`, `due_date`, `competence`; `CHECK` de valores ≥ 0; `UNIQUE` conforme acima.

**Relação com estruturas existentes:** `business_id` → `businesses`; `actor_id`/`user_id` → `profiles`; padrão de log inspirado em `business_events`.

---

## F. COMPARAÇÃO MERCADO PAGO × ASAAS

> Consulta em **02/12/2026**, em fontes oficiais e secundárias. **Tarifas variam por contrato/conta** — os valores abaixo são as tabelas públicas padrão; a condição específica deve ser confirmada no painel da conta.

### F.1 Recursos

| Recurso | Mercado Pago | Asaas |
|---|---|---|
| Conta Pessoa Física (sem CNPJ) | **Sim** (Conta Negócio PF) | **Sim** (PF aceita) |
| Pix (cobrança por API) | Sim — 0,99% online, **D0** | Sim — **100 recebimentos grátis/mês (PF)**; acima, por contrato |
| Cartão de crédito | Sim | Sim |
| Cartão de débito | Sim (fluxos específicos/histórico) | Sim |
| Recorrência no cartão | **Sim** — API de Assinaturas (preapproval), mensal/semanal/anual, retentativas | Sim — assinaturas; **tokenização exige habilitação em produção** |
| Pix Automático | Suportado pelo MP (requer conta/integração apta) | **Só PJ com CNPJ ativo há ≥ 6 meses** → **não atende PF** |
| API de cobrança/consulta | Sim (Orders/Payments, Assinaturas) | Sim (Payments, Subscriptions, Checkout) |
| Webhooks | Sim — **HMAC `x-signature`** + chave secreta | Sim — **`asaas-access-token`** (authToken); entrega *at-least-once*; retries (até 15 falhas) |
| Confirmação de pagamento | Via webhook + consulta à API | Via webhook + consulta à API |
| Cancelamento de recorrência | Sim (API de assinaturas) | Sim |
| Estorno/contestação | Sim | Sim |
| Comprovantes | Via painel/API | Via painel/API |
| Sandbox | Sim | Sim |

### F.2 Comparação financeira (padrão público, sujeito a negociação)

| Provedor | Modalidade | Tarifa informada | Prazo de recebimento | Fonte / data |
|---|---|---|---|---|
| Mercado Pago | Pix (link/checkout) | 0,99% | na hora (D0) | Páginas públicas MP / calculadoras, 24/11–02/12/2026 |
| Mercado Pago | Crédito à vista | 4,98% (D0) / 4,48% (D14) / 3,99% (D30) | conforme prazo | idem (novo vendedor: liberação em 7 dias) |
| Mercado Pago | Débito | ~1,99% (referência maquininha) | — | confirmar no painel |
| Asaas | Pix (PF) | **Grátis até 100/mês**; depois, taxa por contrato | na hora | asaas.com/pix-asaas, 24/11/2026 |
| Asaas | Crédito à vista | **R$ 0,49 + 2,99%** | até ~32 dias (ou antecipação) | tabela Asaas (via AbacatePay), 24/11/2026 |
| Asaas | Débito | **R$ 0,35 + 1,89%** | — | idem |
| Asaas | Mensalidade/adesão | Não há | — | asaas.com/precos-e-taxas |

> **Aviso:** valores de terceiros (AbacatePay, calculadoras) foram usados apenas como referência; a **condição contratual da conta** prevalece e deve ser confirmada no painel antes de qualquer decisão.

### F.3 Simulação obrigatória — contribuição de R$ 20,00

O associado **sempre paga R$ 20,00**. A tarifa é absorvida pelo Tem Aki no Bairro.

| Cenário | Tarifa | Valor líquido recebido | Custo absorvido |
|---|---|---|---|
| MP — Pix (0,99%) | R$ 0,198 | **R$ 19,80** | R$ 0,20 |
| MP — Crédito à vista (4,98%, D0) | R$ 0,996 | **R$ 19,00** | R$ 1,00 |
| Asaas — Pix (dentro da franquia PF de 100/mês) | R$ 0,00 | **R$ 20,00** | R$ 0,00 |
| Asaas — Crédito à vista (R$ 0,49 + 2,99%) | R$ 1,088 | **R$ 18,91** | R$ 1,09 |

### F.4 Recomendação técnica (sem ativar integração)
**Recomendação preliminar: Asaas**, para o cenário atual (conta **Pessoa Física**, foco em **Pix manual**, volume pequeno):
- Pix essencialmente **sem custo** até 100 recebimentos/mês (cobre com folga um diretório local).
- Cartão mais barato que o MP (R$ 0,49 + 2,99% vs 4,98%).
- Webhooks simples com `authToken` e idempotência por id.

**Ressalvas obrigatórias:**
- **Pix Automático** só existe para **PJ (CNPJ ≥ 6 meses)** — incompatível com PF. Se recorrência automática via Pix for prioridade, será necessário **CNPJ** (o que muda o provedor/conta).
- Recorrência no cartão do Asaas **exige habilitação de tokenização** em produção.
- O **Mercado Pago** é a alternativa se a prioridade for **recorrência no cartão** e **Pix Automático** com conta PF, mas a tarifa de cartão (4,98%) e o Pix (0,99%) são mais caros.

**Decisão final depende de:** (a) manter PF ou formalizar CNPJ; (b) se recorrência automática será exigida já no lançamento; (c) tarifa contratual real da conta.

---

## G. SEGURANÇA FINANCEIRA

### G.1 Confirmação de pagamentos
- Confirmação **exclusivamente no backend**; nunca confiar no retorno do navegador.
- Validar autenticidade do webhook: **MP → HMAC `x-signature`**; **Asaas → header `asaas-access-token`**.
- Consultar a API do provedor quando necessário para reconciliar.
- **Comprovante enviado pelo usuário NÃO é confirmação** (o texto legal atual prevê conferência manual — que será substituída pela confirmação automática do provedor).

### G.2 Prevenção de duplicidades
- **Idempotência** por `provider_event_id` (tabela `billing_provider_events`) e por `provider_payment_id` (`UNIQUE`).
- Webhooks *at-least-once*: processar uma vez, gravar antes de responder, responder 200 rápido.
- Proteção contra cobrança/baixa duplicada: `UNIQUE (business_id, competence)` nas faturas.
- Reconciliação periódica sistema ↔ provedor.

### G.3 Proteção de dados
- **Não armazenar** número completo de cartão nem CVV (dados ficam no provedor; usar tokenização/hospedado).
- Segredos (`ASAAS_API_KEY`/`MP_ACCESS_TOKEN`, `*_WEBHOOK_SECRET`) **somente** em variáveis de ambiente protegidas (Vercel), nunca no frontend nem no repositório.
- Respeitar RLS/escopo: responsável só vê o financeiro das **suas** empresas; admin vê tudo.
- Logs **sem PII** (padrão já adotado no projeto).

### G.4 Auditoria
- Registrar toda ação administrativa relevante (baixa manual, isenção, estorno, alteração de vencimento, suspensão, reativação, correção) em **`billing_audit_log`** com `actor_id`, `reason`, `before/after`.
- **Gap atual:** não existe trilha de auditoria genérica; será criada especificamente para o financeiro.

---

## H. EXPERIÊNCIA DO ASSOCIADO E DO ADMINISTRADOR

### H.1 Associado
- **Local sugerido:** evoluir [OwnerDashboard.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/pages/OwnerDashboard.tsx) ("Meus Negócios") para exibir, por empresa: nome, **valor R$ 20,00**, situação financeira, próximo vencimento, e acesso ao financeiro individual.
- **Financeiro individual da empresa:** mensalidades, pagamentos, valores pagos/pendentes, comprovantes, **compartilhar comprovante pelo WhatsApp (iniciado pelo usuário)**, escolher manual/recorrente (quando disponível), consultar/cancelar recorrência.
- Linguagem simples (público com pouca familiaridade tecnológica), botões altos (52–56px), tokens de design existentes.
- **Nota de escopo:** exige, antes, o vínculo responsável↔empresa (hoje o painel mostra negócios de terceiros — falha a corrigir).

### H.2 Administrador
- **Integrar ao `AdminLayout` existente** (novo item "Financeiro"), **sem painel paralelo**.
- Indicadores: total de empresas com mensalidade, total recebido, total pendente, tarifas, receita líquida, em dia, inadimplentes, suspensas, histórico de recebimentos, relatórios por competência, histórico por empresa.
- Filtros por período, situação e empresa.
- Ações administrativas respeitando papéis existentes + **registro de auditoria**.

---

## I. DEPENDÊNCIAS EXTERNAS

- **Conta no provedor escolhido** (Asaas ou Mercado Pago), em PF (ou CNPJ, se recorrência automática/Pix Automático for exigida).
- **Credenciais/segredos** (novas variáveis de ambiente na Vercel — Production e Preview):
  - `PAYMENT_PROVIDER` (ex.: `asaas`)
  - `ASAAS_API_KEY` / `ASAAS_WEBHOOK_AUTH_TOKEN`
  - ou `MP_ACCESS_TOKEN` / `MP_WEBHOOK_SECRET`
  - `PUBLIC_APP_URL` (para URLs de retorno/webhook), se necessário.
- **Habilitações:** tokenização de cartão (Asaas) e/ou assinaturas (MP); **Pix Automático exige PJ**.
- **URL pública de webhook** (HTTPS) — Vercel fornece.
- Reaproveitar as variáveis existentes: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_TOKEN` (ver [PROD_SETUP.md](file:///c:/Projetos/Tem_Aki_no_Bairro/PROD_SETUP.md)).

---

## J. PLANO DE IMPLEMENTAÇÃO POR FASES (proposta — não executar)

| Fase | Objetivo | Dependências | Riscos |
|---|---|---|---|
| **F0** | Fechar decisões comerciais pendentes (item K) | Aprovação do responsável | Bloqueia F3+ |
| **F1** | Criar **vínculo responsável↔empresa** (`business_owners`) + backfill + ajustar `OwnerDashboard`/`GET /businesses` para escopo | Regra de backfill (K) | Sem isso, o módulo não existe |
| **F2** | Modelo de dados financeiro (tabelas E.2) via migration idempotente | F1 | Integridade histórica/índices |
| **F3** | Integração backend com o provedor (client, criar/consultar cobrança, webhook idempotente) em **sandbox** | F2 + conta/credenciais | Idempotência, segurança do webhook |
| **F4** | Área financeira do associado (Owner) | F3 | UX para público não técnico |
| **F5** | Painel financeiro admin (integrado ao `AdminLayout`) | F3 | Não duplicar estrutura admin |
| **F6** | Comprovantes + notificações (canais existentes) | F3 | Compartilhamento iniciado pelo usuário |
| **F7** | Inadimplência e visibilidade pública (usa `lifecycle`), **sem** exclusão de dados | F5 + regras aprovadas | Não afetar visibilidade indevidamente |
| **F8** | Atualização de Termos de Uso e Política de Privacidade | F0 | Divergência de valor (R$25 → R$20) e compartilhamento com provedor |
| **F9** | Testes de ponta a ponta em sandbox + hardening (RLS/segredos/auditoria) | F3–F8 | Só ir a produção após sandbox |

Riscos transversais: (1) ausência de vínculo responsável↔empresa; (2) migração 04 não aplicada em produção; (3) divergência de status `active`×`approved`; (4) funções da M3 ausentes em produção.

---

## K. DECISÕES AINDA PENDENTES (dependem do responsável)

**Comerciais (não aprovar por conta própria):**
1. Dia de vencimento mensal.
2. Data exata de início da cobrança.
3. Prazo de tolerância após o vencimento.
4. Calendário/critérios de suspensão por inadimplência.
5. Política de reajuste.
6. Política de descontos, isenções e cortesias.
7. Regras de cancelamento, estorno e contestação.
8. Tratamento de pagamentos após o vencimento.
9. **Regra de backfill do vínculo responsável↔empresa** (quem é o responsável de cada negócio hoje?).
10. **Conta PF ou CNPJ?** (define Pix Automático/recorrência).
11. **Provedor definitivo** (Asaas × Mercado Pago).

**Já definido (não tratar como simulação):** valor **R$ 20,00 por empresa/mês**; tarifas absorvidas; sem retroatividade; histórico a partir da implantação.

**Divergência documental a resolver (item H/I):** Termos de Uso atuais ([legalDocuments.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/src/content/legalDocuments.ts#L124-L139)) fixam **R$ 25,00**, vencimento **dia 15**, tolerância **5 dias**, suspensão **dia 21** e **conferência manual**. O novo modelo define **R$ 20,00** e confirmação automática. Os documentos precisarão ser atualizados (F8).

---

## L. CONCLUSÃO

- A arquitetura atual **é compatível** com a implementação do módulo: existe um dispatcher único bem estruturado, autenticação/autorização server-side, acesso seguro via `service_role`, padrões consolidados de idempotência, lifecycle e eventos, além de um `AdminLayout` para o painel.
- **Há um bloqueador central:** **não existe** o vínculo entre responsável e empresa. Enquanto ele não for criado, o módulo não pode cumprir "cada empresa tem seu financeiro, acessível apenas pelo seu responsável".
- **Primeira etapa de desenvolvimento recomendada:** **F1 — criar o vínculo responsável↔empresa** (`business_owners`), com backfill aprovado, e corrigir o `OwnerDashboard`/`GET /businesses` para respeitar esse escopo. Sem F1, as fases seguintes ficam sem base.
- Do ponto de vista **financeiro**, para a realidade atual (**Pessoa Física**, foco Pix manual), o **Asaas** tende a ser o mais econômico (Pix grátis até 100/mês; cartão mais barato), com a ressalva de que **Pix Automático exige CNPJ**.

---

## ENCERRAMENTO E CONFIRMAÇÕES

1. Relatório completo apresentado (este documento).
2. **Nenhum arquivo existente foi alterado.** O único artefato novo é **este relatório** (arquivo não rastreado, de documentação).
3. **Nenhum comando de escrita foi executado no banco** (a conexão MCP do Supabase, inclusive a via somente leitura, não estava disponível nesta sessão).
4. **Não houve commit, push ou deploy.**
5. **Estado final do Git:** inalterado em relação ao estado inicial (branch `restore_main`, HEAD `1fdd222`, `twa/gradle.properties` modificado e `releases/` não rastreado preservados; acrescido apenas deste relatório como arquivo não rastreado).
6. Aguardando **autorização expressa** para a próxima fase.

**Não iniciar a implementação automaticamente.**

---

## FONTES CONSULTADAS (provedores)

- [Asaas — Pix](https://www.asaas.com/pix-asaas)
- [Asaas — Preços e taxas](https://www.asaas.com/precos-e-taxas)
- [Asaas — Webhooks (receber eventos)](https://docs.asaas.com/docs/receba-eventos-do-asaas-no-seu-endpoint-de-webhook)
- [Asaas — FAQ de Webhooks](https://docs.asaas.com/docs/faq-de-webhooks)
- [Asaas — Assinatura com cartão de crédito](https://docs.asaas.com/docs/criando-assinatura-com-cartao-de-credito)
- [Asaas — Pix Automático (blog)](https://blog.asaas.com/release/pix-automatico/)
- [Asaas — Taxas do Pix Automático](https://central.ajuda.asaas.com/hc/pt-br/articles/41912520942235-Quais-s%C3%A3o-as-taxas-do-Pix-Autom%C3%A1tico-no-Asaas)
- [Mercado Pago — Conta Negócio](https://www.mercadopago.com.br/conta-negocio)
- [Mercado Pago — Webhooks (assinatura HMAC x-signature)](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/payment-notifications)
- [Mercado Pago — Assinaturas (visão geral)](https://www.mercadopago.com.br/developers/pt/docs/subscriptions/overview)
- [Mercado Pago — Prazo de recebimento](https://www.mercadopago.com.br/blog/prazo-recebimento-link-de-pagamento)
- [Mercado Pago — Pix Automático](https://www.mercadopago.com.br/blog/pix-automatico-assinaturas-contas-recorrentes)

*Documento gerado em auditoria somente-leitura. Nenhuma configuração de provedor foi criada e nenhuma cobrança foi realizada.*
