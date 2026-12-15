# TEM AKI NO BAIRRO — MÓDULO FINANCEIRO
## FASE 2.1 — Especificação Técnica Consolidada (READ-ONLY)

> **Tipo:** revisão documental e consolidação da especificação técnica.
> **Modo:** READ-ONLY — nenhuma implementação, migration, endpoint, dependência, SQL ou alteração de código.
> **Base:** consolida a [ESPECIFICACAO_TECNICA_MODULO_FINANCEIRO.md](file:///c:/Projetos/Tem_Aki_no_Bairro/ESPECIFICACAO_TECNICA_MODULO_FINANCEIRO.md)
> (Fase 2), incorporando as **decisões aprovadas** pelo responsável e as correções técnicas da revisão (Fase 2.1).
> Preserva a estrutura original e **não remove** informações úteis das fases anteriores.
>
> **Documento revisado nesta fase:** este arquivo
> ([ESPECIFICACAO_TECNICA_MODULO_FINANCEIRO.md](file:///c:/Projetos/Tem_Aki_no_Bairro/ESPECIFICACAO_TECNICA_MODULO_FINANCEIRO.md)).
> **Nenhum outro arquivo foi modificado.** Relatórios anteriores
> ([AUDITORIA_FASE_FINANCEIRA_1.md](file:///c:/Projetos/Tem_Aki_no_Bairro/AUDITORIA_FASE_FINANCEIRA_1.md),
> [AUDITORIA_MODULO_FINANCEIRO_FASE_1.md](file:///c:/Projetos/Tem_Aki_no_Bairro/AUDITORIA_MODULO_FINANCEIRO_FASE_1.md))
> foram **preservados**.
>
> **Limitação de validação (mantida):** a integração/MCP do Supabase **não está disponível**
> (`supabase_get_project`/`supabase_get_tables` retornaram “command not found”). O banco de
> produção **não foi validado ao vivo** — inclusive a aplicação da **migration 04**. Toda
> afirmação sobre o banco deriva de código/migrations versionados (“conforme repositório”).
> “A ausência de conexão de escrita com o Supabase **não autoriza presumir** que a estrutura de
> produção esteja atualizada.” Procedimento de verificação na §8.3.

> **Legenda de marcações usadas no documento:**
> **[APROVADO]** decisão já consolidada pelo responsável · **[OBRIGATÓRIO]** requisito técnico
> obrigatório · **[PENDÊNCIA]** verificação pendente · **[DECISÃO FUTURA]** item que ainda
> depende de decisão.

---

## 1. RESUMO EXECUTIVO

O projeto **Tem Aki no Bairro** (React 19 + TypeScript + Vite + Supabase/PostgreSQL + Vercel)
terá um módulo financeiro de **mensalidade de R$ 20,00 por negócio**, com:

- **Administrador único** (`dsdodo18@hotmail.com`), que cadastra negócios e opera o financeiro.
- **Associados sem conta/login** — o responsável financeiro acessa por **link individual privado**
  (bearer), criado e enviado manualmente pelo administrador.
- **Pagamento por Pix** (chave + **QR Code BR Code/EMV válido**), **confirmação MANUAL** pelo
  administrador após conferir o crédito no extrato bancário. **Sem gateway** na primeira versão.
- **Regras:** vencimento dia 10, tolerância até dia 15, **suspensão a partir do dia 16**.
- **Reativação manual** (não automática) após pagamento de inadimplência.
- **Relatório financeiro geral** central no painel administrativo (indicadores, filtros,
  exportação CSV + impressão/PDF). **Não é secundário.**

O módulo **reaproveita padrões consolidados**: dispatcher único, `service_role` no backend,
autorização `admin` server-side, o **padrão de link privado** (`business_report_shares` com hash
SHA-256) e o **ciclo de vida** (`businesses/:id/lifecycle`).

**Achado decisivo (Fase 1):** como o responsável **não tem conta**, **não se cria** `business_owners`
nem estrutura de proprietários com autenticação — a identificação se dá **exclusivamente pelo link
vinculado ao `business_id`**. Preservado nesta especificação.

### 1.1 Decisões incorporadas na Fase 2.1 (resumo)
1. **Reativação exclusivamente manual** pelo administrador; preservação do **estado anterior** da empresa. (§3.1)
2. **Empresas cadastradas no mês** começam a pagar **na competência seguinte** (sem rateio/retroatividade). (§3.2)
3. **Sem pagamentos parciais** — quitação integral em **uma única confirmação**. (§3.3)
4. **Integridade relacional** pagamento↔fatura↔empresa via **chave estrangeira composta**. (§3.4)
5. **`due_date` como `DATE`** e campo **separado** para a data do crédito bancário. (§3.5)
6. **QR Code Pix BR Code/EMV válido** (CRC16), preferencialmente **client-side**, dependência leve. (§3.6)
7. **Rate limiting próprio** (controle atômico no banco), **sem serviço pago**; IP por **hash/HMAC**. (§3.7)
8. **Geração on-demand idempotente** + **rotina diária de inadimplência** separada (Vercel a verificar). (§3.8)
9. **Sessão:** inatividade **30 min**, máximo absoluto **30 dias**, renovação deslizante controlada. (§3.9)
10. **Rotas:** frontend `/financeiro/*` × backend `/api/billing/*`, com separação de responsabilidades. (§3.10)
11. **Documentos legais:** etapa obrigatória e separada antes do lançamento. (§3.11)

---

## 2. DECISÕES COMERCIAIS CONSOLIDADAS **[APROVADO]** (não reabrir)

| Item | Decisão |
|---|---|
| Mensalidade | **R$ 20,00** |
| Unidade de cobrança | **Por negócio cadastrado** |
| Periodicidade | Mensal |
| Quantidade de anúncios | **Uma mensalidade por negócio**, independente de anúncios/serviços |
| Vários negócios | Cada negócio paga a **sua própria** mensalidade |
| Início da cobrança | **01/01/2027** (competência `2027-01`) |
| Vencimento | **Dia 10** de cada mês |
| Tolerância | **5 dias corridos** (até o dia 15) |
| Suspensão por inadimplência | **A partir do dia 16** |
| Reativação por pagamento | **Manual pelo administrador** (não automática) |
| Pagamento inicial | **Pix** |
| Gateway | **Não utilizar** na primeira versão |
| Confirmação | **Manual** pelo administrador |
| Comprovante | Enviado pelo responsável via **WhatsApp** (não é confirmação) |
| Verificação | Conferência do **crédito no extrato bancário** |
| Pagamentos parciais | **Não aceitos** (quitação integral em uma única confirmação) |
| Empresa cadastrada no mês | Primeira cobrança na **competência seguinte** |
| Histórico | A partir da implantação oficial |
| Cobrança retroativa | **Não haverá** |
| Acesso do responsável | **Link individual privado por negócio** |
| Login e senha | **Não haverá** |
| OTP | **Não haverá** |
| Relatório financeiro | **Central no painel administrativo** |

**Fuso horário oficial:** `America/Fortaleza`.

**Documentos legais (valor alinhado):** o valor em
[legalDocuments.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/src/content/legalDocuments.ts#L123-L190)
já está em **R$ 20,00** (alinhado à regra vigente); as datas (dia 10 / tolerância até 15 / suspensão a partir do 16) estão coerentes. Ver §3.11 e §13.

---

## 3. ARQUITETURA PROPOSTA

### 3.1 Princípios
1. **`business_id` é a raiz da obrigação.** A mensalidade de um negócio nunca quita a de outro.
2. **Somente leitura** para o responsável (primeira versão).
3. **Autorização exclusivamente no servidor.** O `business_id` **nunca** vem do navegador como
   prova de acesso — é derivado do contexto autenticado (token/sessão). (§13.3)
4. **Sem gateway, sem OTP, sem conta de associado.** **[APROVADO]**
5. **Imutabilidade do histórico:** corrigir por cancelamento/estorno + auditoria, nunca por `DELETE`.
6. **Reativação manual** de empresas inadimplentes, preservando o **estado anterior**. **[APROVADO]** (§3.1.0)
7. **Integridade relacional** entre pagamento, fatura e empresa. **[OBRIGATÓRIO]** (§3.4)

### 3.1.0 Reativação e preservação do estado anterior **[APROVADO]**
- A reativação de empresa suspensa por inadimplência é **exclusivamente manual**, feita pelo
  administrador. **Não** há reativação automática após confirmação de pagamento.
- O sistema deve **registrar e preservar** o estado anterior da empresa **antes** da suspensão
  financeira, permitindo identificar no mínimo:
  1. **Status anterior** (`status` de `businesses`).
  2. **Estado anterior do ciclo de vida** (`lifecycle_state`).
  3. **Motivo anterior da situação** (`lifecycle_reason`).
  4. **Data da suspensão financeira.**
  5. **Motivo da suspensão financeira.**
- A suspensão por inadimplência **não pode apagar nem sobrescrever** informações de uma situação
  anterior.
- Empresa que já estava inativa por **outro motivo** não pode ser tratada como suspensa
  exclusivamente por inadimplência nem reativada automaticamente.
- Quando não for possível determinar com segurança o estado anterior, **exige-se análise manual**
  do administrador.
- Implementação: colunas de estado anterior em `businesses` (§4.7) + registro em
  `billing_audit_log`. Detalhes em §7 e §8.

### 3.2 Componentes
- **Backend:** novos recursos no **dispatcher único** [api/[...path].ts](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts)
  sob `/api/billing/*` (e `/api/billing/public/*`). Mantém o padrão `[resource, a, b]`
  ([handler](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts#L1693-L1695)).
- **Acesso a dados:** `getSupabaseAdmin()` (`service_role`) para toda leitura/escrita
  ([supabase.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/supabase.ts#L5-L13)).
- **Autorização admin:** `requireAuth` + `requireRole(user, ['admin'])`
  ([auth.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/auth.ts#L84-L93)).
- **Frontend:** mediado pela API ([api.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/src/services/api.ts));
  **não** usa `supabase-js`. Rotas em `/financeiro/*` (§3.10).
- **Rota do link privado:** pública, **fora dos layouts**, espelhando
  `relatorio-compartilhado/:token` ([App.tsx#L726](file:///c:/Projetos/Tem_Aki_no_Bairro/src/App.tsx#L726)).

### 3.3 Fluxo macro
```
[Administrador] --cria link--> [token 256 bits] --envia WhatsApp--> [Responsável]
       |                                                                    |
       | confirma pagamento (manual)                    abre link -> troca por sessão (cookie)
       v                                                                    v
[Painel Admin Financeiro] <--- service_role --- [Dispatcher /api/billing] ---> [Supabase]
       ^                                                                    ^
       | relatório geral / suspensão/reativação          área financeira SÓ LEITURA (cookie)
```

### 3.4 Integridade relacional pagamento ↔ fatura ↔ empresa **[OBRIGATÓRIO]**
- `invoice_payments` mantém `business_id` **denormalizado** para acelerar o relatório geral.
- Para **impedir inconsistência** (pagamento de uma empresa vinculado à fatura de outra),
  adota-se **chave estrangeira composta**:
  - Em `business_invoices`: **`UNIQUE (id, business_id)`**.
  - Em `invoice_payments`: **`FOREIGN KEY (invoice_id, business_id)` → `business_invoices(id, business_id)`**.
- Assim, é **impossível** registrar um pagamento cujo `business_id` divirja da empresa da fatura.
- Reforço adicional: o servidor **valida** `amount_cents` do pagamento contra o da fatura (§6.4).

### 3.5 Datas e horários **[OBRIGATÓRIO]**
- **`due_date` armazenada como `DATE`** (sem horário artificial como `23:59:59`).
- Regras de negócio em `America/Fortaleza`: **vencimento dia 10**, **tolerância até o dia 15
  (inclusive)**, **suspensão a partir do dia 16**.
- A lógica deve funcionar corretamente na **virada do mês e do ano**.
- A **confirmação do pagamento** usa **horário gerado pelo servidor** (`confirmed_at timestamptz`).
- A **data efetiva do crédito bancário** (quando informada) é registrada em **campo separado**
  (`credit_date date`), **sem** confundi-la com o momento da confirmação administrativa.

### 3.6 QR Code Pix **[APROVADO]** **[OBRIGATÓRIO]**
- Gerar **QR Code Pix válido** no padrão **BR Code/EMV**; **não** usar QR genérico com a chave em texto.
- A solução deve:
  - Gerar **payload Pix válido** (campos EMV: Payload Format Indicator, Merchant Account
    Information com a chave, Merchant Name, Merchant City, Amount, Transaction ID quando aplicável);
  - Identificar corretamente o **recebedor**;
  - Conter o **valor da cobrança** (R$ 20,00);
  - Incluir **identificador da transação** quando aplicável;
  - **Validar o conteúdo** do payload;
  - **Calcular e validar o CRC16**;
  - Possuir **testes automatizados do payload e do CRC16** (§16).
- **Dependência leve, mantida e compatível** com o projeto.
- Implementação **preferencialmente client-side**, **sem expor credenciais** nem informações
  administrativas.
- A geração do QR Code **não significa** que o pagamento foi realizado. (§10.4, §6.1)

### 3.7 Proteção contra tentativas abusivas (rate limiting) **[APROVADO]** **[OBRIGATÓRIO]**
- Solução **própria**, **sem contratação de serviço externo pago**.
- **Controle atômico baseado no banco de dados** (tabela `billing_rate_limits`, §4.7.1).
- Definir e documentar:
  - **Limite de tentativas** de troca de token (ex.: `N` tentativas por janela — a calibrar).
  - **Janela de tempo** (ex.: janela deslizante por minuto/hora).
  - **Bloqueio temporário** (`blocked_until`) ao exceder.
  - **Expiração dos registros** de controle (`expires_at`, com limpeza).
  - **Proteção contra concorrência** (incremento atômico via `INSERT ... ON CONFLICT ... DO UPDATE ... RETURNING`).
  - **Identificação de origem por hash/HMAC do IP** (`key_hash = HMAC(segredo, ip + ':' + scope)`).
- **Proibido** armazenar IP em texto puro sem necessidade justificada.
- Prever também **controle de origem da requisição**: validação de **`Origin`** e metadados
  **`Sec-Fetch-*`** quando disponíveis (§13.4).

### 3.8 Geração de faturas e rotina de inadimplência **[APROVADO]**
- **Geração de faturas mantida sob demanda, com operação idempotente.**
- **Garantia** de que uma mesma empresa **não** receba duas faturas para a mesma competência
  (**restrição única** + `ON CONFLICT`).
- **Rotina diária protegida** para inadimplência/suspensão a partir do dia 16 (idempotente,
  auditável e segura).
- Geração de faturas e rotina de suspensão são **responsabilidades distintas**. (§5 e §7)
- **Antes de definir a implementação da rotina agendada, verificar** **[PENDÊNCIA]**:
  - Plano atual da Vercel;
  - Disponibilidade de **Cron Jobs**;
  - **Limites** aplicáveis;
  - Configuração atual do [vercel.json](file:///c:/Projetos/Tem_Aki_no_Bairro/vercel.json)
    (hoje **não há** `crons` configurado — “conforme repositório”);
  - Existência ou ausência de rotinas agendadas.
- **Não presumir** que o projeto já possui cron configurado.

### 3.9 Sessões financeiras privadas **[APROVADO]**
- Modelo de **link individual e privado** por empresa (mantido).
- Parâmetros aprovados:
  - Token inicial com **≥ 256 bits** de entropia;
  - Armazenamento **apenas do hash** do token;
  - **Exibição do link completo uma única vez** ao administrador;
  - Troca do token por **sessão protegida em cookie `HttpOnly`**;
  - Cookie com **`Secure`** e **`SameSite`** apropriado;
  - **URL limpa** após a troca;
  - **Nenhum token** em `localStorage`/`sessionStorage`;
  - **Revogação do link** invalida **todas** as sessões relacionadas.
- **Política de sessão [APROVADO]:**
  - Expiração por **inatividade: 30 minutos**;
  - **Tempo máximo absoluto: 30 dias**;
  - **Renovação deslizante controlada**;
  - **Não** renovar/rotacionar a sessão a cada requisição;
  - **Rotacionar** em **novo processo de troca de link** ou **emissão de nova credencial**.
- A sessão é **vinculada à empresa no servidor**. O backend **nunca** confia em `business_id`
  do navegador para determinar acesso.
- **CSRF** e **validações de origem** no processo de troca do token. (§9.3, §13.4)

### 3.10 Organização das rotas **[APROVADO]**
- **Frontend:** `/financeiro/*`.
- **Backend:** `/api/billing/*`.
- Documentar a separação entre:
  - Troca do token inicial por sessão;
  - Consulta da sessão financeira;
  - Consulta de faturas;
  - Consulta do histórico;
  - Revogação de acesso;
  - Operações administrativas.
- **Não** misturar endpoints **públicos** de troca de token com endpoints **autenticados** da
  área financeira. (§14)

### 3.11 Documentos legais **[APROVADO]** **[PARCIALMENTE CONCLUÍDO]**
Registrar como **etapa obrigatória e separada**, antes do lançamento da cobrança:
- Atualizar o valor de **R$ 25,00 → R$ 20,00** nos documentos legais (**concluído** — documentos já em R$ 20,00);
- Revisar os **termos de serviço**;
- Revisar a **política de privacidade**;
- Conferir a descrição da **taxa de manutenção**;
- Conferir as regras de **vencimento e tolerância** (dia 10 / até 15);
- Conferir as regras de **suspensão** (a partir do 16);
- Verificar a **transparência** sobre pagamentos e **confirmação manual**.
- A **atualização de valor** nos documentos legais já está aplicada; a **revisão jurídica formal** dos
  textos permanece como **etapa específica** antes de **01/01/2027**.

---

## 4. MODELO DEFINITIVO DE DADOS

> **Avaliação crítica da proposta da Fase 1:** os 6 nomes sugeridos foram considerados adequados.
> Ajustes consolidados: (a) `business_payments` → **`invoice_payments`**; (b) **`business_id`
> denormalizado** com **FK composta** (§3.4); (c) `due_date` como **`DATE`** (§3.5); (d) campo
> **`credit_date`** separado; (e) página de **estado anterior** em `businesses` (§3.1.0/§4.7);
> (f) tabela **`billing_rate_limits`** (§3.7/§4.7.1). Nada foi criado nesta fase.

Notações: `PK` chave primária · `FK` chave estrangeira · `NN` NOT NULL · `UQ` único.

### 4.1 `billing_settings` — configuração financeira (singleton)
| Atributo | Definição |
|---|---|
| **Nome** | `billing_settings` |
| **Finalidade** | Guardar parâmetros do módulo e os dados da chave Pix (BR Code). |
| **Campos / Tipo / Obrig. / Chave** | `id` uuid PK NN (linha única) · `pix_key_type` text NN (`cpf\|cnpj\|email\|phone\|random`) · `pix_key` text NN · `pix_holder_name` text NN · `pix_holder_city` text NN (exigido pelo BR Code) · `amount_cents` int NN default 2000 · `due_day` smallint NN default 10 · `tolerance_days` smallint NN default 5 · `suspension_day` smallint NN default 16 · `instructions` text · `updated_at` timestamptz NN · `updated_by` uuid FK→`profiles.id` |
| **FK** | `updated_by` → `profiles(id)` |
| **Índices** | PK suficiente (tabela singleton). |
| **UNIQUE** | Garantir **linha única** (PK fixa ou coluna `singleton boolean` com `CHECK`). |
| **Integridade** | `CHECK (amount_cents = 2000)`; `CHECK (due_day = 10)`; `CHECK (tolerance_days = 5)`; `CHECK (suspension_day = 16)`. |
| **Exclusão** | **Proibida**; alterar por UPDATE com auditoria. |
| **Dados sensíveis / acesso** | Chave Pix **não é segredo**, mas só aparece na **área financeira autorizada** (admin/sessão). **Nunca** em endpoint/página pública. |

### 4.2 `business_invoices` — mensalidade por negócio e competência
| Atributo | Definição |
|---|---|
| **Nome** | `business_invoices` |
| **Finalidade** | Representar a obrigação mensal de cada negócio. |
| **Campos / Tipo / Obrig. / Chave** | `id` uuid PK NN default `gen_random_uuid()` · `business_id` uuid NN FK→`businesses(id)` · `competence` text NN (`YYYY-MM`) · `amount_cents` int NN default 2000 · `due_date` **date** NN · `status` text NN default `open` (`open\|paid\|overdue\|exempt\|canceled`) · `paid_at` timestamptz · `created_at` timestamptz NN default `now()` · `updated_at` timestamptz NN default `now()` |
| **FK** | `business_id` → `businesses(id)` **`on delete restrict`** |
| **Índices** | `UNIQUE (business_id, competence)`; **`UNIQUE (id, business_id)`** (suporta a FK composta — §3.4); índice em `competence`; índice em `status`; índice em `due_date`. |
| **UNIQUE** | **`UNIQUE (business_id, competence)`** (impede duplicidade); **`UNIQUE (id, business_id)`** (alvo da FK composta). |
| **Integridade** | `CHECK (amount_cents = 2000)`; `CHECK (status in (...))`; `CHECK (competence ~ '^\d{4}-\d{2}$')`. |
| **Exclusão** | **Proibida.** Correção por `canceled` + auditoria. |
| **Dados sensíveis / acesso** | Sem PII. Leitura admin; leitura do responsável **somente** das faturas do negócio da sessão. |

### 4.3 `invoice_payments` — pagamentos/confirmações (quitação integral)
| Atributo | Definição |
|---|---|
| **Nome** | `invoice_payments` |
| **Finalidade** | Registrar a **confirmação integral** de uma fatura (e eventual estorno). |
| **Campos / Tipo / Obrig. / Chave** | `id` uuid PK NN · `invoice_id` uuid NN · `business_id` uuid NN (denormalizado) · `amount_cents` int NN · `method` text NN default `pix` · `payer_name` text · `pix_txid` text · `credit_date` **date** (data efetiva do crédito bancário, opcional) · `confirmed_at` timestamptz NN default `now()` (**gerado no servidor**) · `confirmed_by` uuid NN FK→`profiles(id)` · `status` text NN default `confirmed` (`confirmed\|reversed`) · `reversed_at` timestamptz · `reversed_by` uuid FK→`profiles(id)` · `notes` text · `created_at` timestamptz NN default `now()` |
| **FK** | **`(invoice_id, business_id)` → `business_invoices(id, business_id)`** (FK composta — §3.4); `business_id` → `businesses(id)`; `confirmed_by`/`reversed_by` → `profiles(id)`. |
| **Índices** | `(invoice_id)`; `(business_id)`; `(confirmed_at)`. |
| **UNIQUE** | **Índice único parcial `UNIQUE (invoice_id) WHERE status = 'confirmed'`** — permite **estorno + nova confirmação** sem violar unicidade e garante **1 quitação vigente por fatura**. |
| **Integridade** | `CHECK (amount_cents > 0)`; `CHECK (status in (...))`; **`amount_cents` deve ser igual ao da fatura** (validado no servidor — §6.4). |
| **Exclusão** | **Proibida.** Correção por `reversed` + auditoria. |
| **Dados sensíveis / acesso** | `payer_name` é dado pessoal **mínimo** — nunca em logs; acesso admin; sessão vê apenas linhas do próprio negócio. |

### 4.4 `business_payment_links` — links privados
| Atributo | Definição |
|---|---|
| **Nome** | `business_payment_links` |
| **Finalidade** | Guardar os links individuais (apenas hash). **Espelha `business_report_shares`.** |
| **Campos / Tipo / Obrig. / Chave** | `id` uuid PK NN · `business_id` uuid NN FK→`businesses(id)` · `token_hash` text NN · `label` text · `created_by` uuid FK→`profiles(id)` · `expires_at` timestamptz (opcional) · `revoked_at` timestamptz · `last_access_at` timestamptz · `created_at` timestamptz NN default `now()` |
| **FK** | `business_id`→`businesses` **`on delete restrict`**; `created_by`→`profiles`. |
| **Índices** | `UNIQUE (token_hash)`; `(business_id)`; `(expires_at)`. |
| **UNIQUE** | `UNIQUE (token_hash)`. |
| **Integridade** | Token **nunca** em claro; apenas SHA-256. |
| **Exclusão** | Preferir **revogação** (`revoked_at`); não apagar (rastreabilidade). |
| **Dados sensíveis / acesso** | `token_hash` sensível; acesso **somente** pelo backend (`service_role`), RLS sem policies públicas. |

### 4.5 `business_payment_sessions` — sessões do link
| Atributo | Definição |
|---|---|
| **Nome** | `business_payment_sessions` |
| **Finalidade** | Sessões opacas derivadas de um link (para cookie). |
| **Campos / Tipo / Obrig. / Chave** | `id` uuid PK NN · `link_id` uuid NN FK→`business_payment_links(id)` · `business_id` uuid NN FK→`businesses(id)` · `session_hash` text NN · `created_at` timestamptz NN default `now()` · `last_seen_at` timestamptz NN default `now()` (base da **inatividade 30 min**) · `abs_expires_at` timestamptz NN (**máximo absoluto 30 dias**) · `revoked_at` timestamptz · `ip_hash` text · `ua_hash` text |
| **FK** | `link_id`→`business_payment_links` (`on delete cascade`); `business_id`→`businesses`. |
| **Índices** | `UNIQUE (session_hash)`; `(link_id)`; `(abs_expires_at)`. |
| **UNIQUE** | `UNIQUE (session_hash)`. |
| **Integridade** | Sessão válida **somente** se `revoked_at IS NULL` **e** `now() < abs_expires_at` **e** `now() < last_seen_at + 30 min`. |
| **Exclusão** | Permitida (efêmera); `on delete cascade` do link. |
| **Dados sensíveis / acesso** | `session_hash` sensível; `ip_hash`/`ua_hash` **sem PII reversível** — **nunca** IP bruto. |

### 4.6 `billing_audit_log` — trilha de auditoria financeira
| Atributo | Definição |
|---|---|
| **Nome** | `billing_audit_log` |
| **Finalidade** | Registrar operações importantes (§13.8). |
| **Campos / Tipo / Obrig. / Chave** | `id` uuid PK NN · `entity` text NN (`invoice\|payment\|link\|session\|settings\|business`) · `entity_id` uuid · `action` text NN · `actor_id` uuid FK→`profiles(id)` · `before` jsonb · `after` jsonb · `reason` text · `created_at` timestamptz NN default `now()` |
| **FK** | `actor_id`→`profiles` (nullable p/ ações de sistema). |
| **Índices** | `(entity, entity_id)`; `(created_at)`; `(action)`. |
| **UNIQUE** | — |
| **Integridade** | `before`/`after` **sem segredos** (nunca incluir token/session). |
| **Exclusão** | **Proibida** (append-only). |
| **Dados sensíveis / acesso** | Sem PII excessiva. Acesso admin/serviço. |

### 4.7 Colunas de estado anterior em `businesses` — suspensão financeira **[OBRIGATÓRIO]**
Para preservar o estado anterior antes da suspensão financeira (§3.1.0):
| Coluna | Tipo | Finalidade |
|---|---|---|
| `billing_suspended_at` | timestamptz | Data da **suspensão financeira** (origem). |
| `billing_suspension_reason` | text | **Motivo** da suspensão financeira (ex.: `overdue 2027-01`). |
| `billing_prev_status` | text | **Status anterior** (`businesses.status`). |
| `billing_prev_lifecycle_state` | text | **Estado anterior do ciclo de vida** (`lifecycle_state`). |
| `billing_prev_lifecycle_reason` | text | **Motivo anterior** da situação (`lifecycle_reason`). |
- Preenchidas **somente** na suspensão financeira; **limpas** apenas quando o administrador
  concluir a reativação. **Nunca** sobrescrevem o motivo anterior.
- Alternativa relacional: tabela dedicada `business_billing_holds` (mesma função). A escolha é
  **[DECISÃO FUTURA]** (§19), mantendo-se os **mesmos 5 dados obrigatórios**.

### 4.7.1 `billing_rate_limits` — controle de tentativas (rate limiting) **[OBRIGATÓRIO]**
| Atributo | Definição |
|---|---|
| **Nome** | `billing_rate_limits` |
| **Finalidade** | Controle **atômico** de tentativas (ex.: troca de token), sem serviço pago. |
| **Campos / Tipo / Obrig. / Chave** | `id` uuid PK NN · `key_hash` text NN (**HMAC** de IP+scope) · `scope` text NN (ex.: `token_exchange`) · `attempts` int NN default 0 · `window_started_at` timestamptz NN · `blocked_until` timestamptz · `updated_at` timestamptz NN · `expires_at` timestamptz NN (limpeza) |
| **FK** | — |
| **Índices** | **`UNIQUE (key_hash, scope)`**. |
| **UNIQUE** | `UNIQUE (key_hash, scope)` — base do incremento atômico. |
| **Integridade** | **Nunca** armazenar IP em texto puro; apenas `key_hash`. |
| **Exclusão** | Permitida por expiração (`expires_at`) — rotina de limpeza. |
| **Dados sensíveis / acesso** | `key_hash` não reversível; acesso somente pelo backend. |

### 4.8 Relacionamentos
```
businesses 1─N business_invoices 1─N invoice_payments        (FK composta (invoice_id, business_id))
businesses 1─N business_payment_links 1─N business_payment_sessions
profiles  1─N (*.confirmed_by / *.created_by / *.actor_id)
billing_settings (singleton)
billing_audit_log (append-only)
billing_rate_limits (controle de tentativas)
```
**Política transversal:** FKs de histórico com **`on delete restrict`** (não cascatear a exclusão
de um negócio sobre o financeiro). Só as **sessões** usam `on delete cascade` do link.

### 4.9 Decisões de simplificação consolidadas
- **1 quitação vigente por fatura** (**sem pagamentos parciais**) — índice único parcial
  `UNIQUE (invoice_id) WHERE status = 'confirmed'`. **[APROVADO]**
- **Rate limiting** por tabela própria (`billing_rate_limits`) — **sem** serviço externo pago.
  **[APROVADO]**

---

## 5. REGRAS DE GERAÇÃO DAS MENSALIDADES

### 5.1 Regra base
- **Uma mensalidade por negócio elegível por competência (`YYYY-MM`)**, valor `R$ 20,00`.
- **Primeira competência:** `2027-01`, vencimento **10/01/2027**.
- **Sem retroatividade:** competências anteriores a `2027-01` **não** são geradas.

### 5.2 Elegibilidade (não presumir que todo cadastro é elegível)
Um negócio é **elegível** quando, no momento da geração, **`status = 'active'`** e
**`lifecycle_state = 'active'`** (conforme repositório:
[04_lifecycle_closure.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/migrations/04_lifecycle_closure.sql)).
| Estado | Tratamento |
|---|---|
| Cadastrado (`pending`) | **Não** gera (ainda não publicado). |
| Ativo e elegível | **Gera**. |
| Inativo (`inactive`) | **Não** gera. |
| Suspenso por inadimplência | Já possui fatura (não duplicar). |
| Encerrado (`closed`) | **Não** gera novas faturas. |
| **Cadastrado durante o mês** | **Primeiro pagamento na competência seguinte** (§5.4). **[APROVADO]** |

### 5.3 Estratégia consolidada: **on-demand idempotente** **[APROVADO]**
| Estratégia | Prós | Contras |
|---|---|---|
| **Cron agendado** (Vercel Cron) | Automática; previsível no dia 1. | Exige `crons` no [vercel.json](file:///c:/Projetos/Tem_Aki_no_Bairro/vercel.json) (hoje **não há**); exige proteção do endpoint; exige idempotência. |
| **On-demand** (admin aciona) | Sem infra extra; controle total; idempotente. | Depende de ação humana. |
| **Manual** | Máximo controle. | Inviável na escala. |

**Decisão [APROVADO]:** **geração on-demand idempotente** como mecanismo primário
(`POST /api/billing/invoices/generate { competence }`). Um **cron futuro opcional** pode chamar o
**mesmo núcleo** — **somente após** a verificação da Vercel (§3.8). O núcleo garante idempotência
com `INSERT ... ON CONFLICT (business_id, competence) DO NOTHING` (padrão já usado no projeto).

### 5.4 Empresas cadastradas durante o mês **[APROVADO]**
- Empresa cadastrada no decorrer de um mês **começa a pagar na competência seguinte**.
- **Exemplo:** cadastro em **05/01/2027** → primeira cobrança em **fevereiro/2027**;
  cadastro em **25/01/2027** → primeira cobrança em **fevereiro/2027**.
- **Não há cobrança proporcional** nem **retroativa**.
- Regra de implementação: gera-se fatura de uma competência `C` para negócio cuja **data de
  cadastro** (em `America/Fortaleza`) seja **anterior ao primeiro dia de `C`**.

### 5.5 Requisitos técnicos da geração
- **Idempotência:** a chave `(business_id, competence)` garante que reexecuções **não duplicam**.
- **Reexecução segura:** repetir a geração apenas repovoa o que faltar.
- **Falhas temporárias:** operação por lotes; contabilizar inseridos/ignorados; permitir repetir.
- **Fuso:** competência e `due_date` calculados em `America/Fortaleza`; `due_date` é `DATE` (§3.5).
- **Alterações de status no meio do mês:** refletem na **próxima** geração; faturas já emitidas
  **não** são removidas automaticamente (correção por `canceled` + auditoria).
- **Negócios suspensos/inativos/encerrados:** não recebem **novas** faturas.

### 5.6 Cron futuro (se aprovado após verificação) **[PENDÊNCIA]**
- Declarado em `vercel.json` (`crons`; ex.: `{ "path": "/api/billing/cron/generate", "schedule": "0 6 1 * *" }`).
- **Proteção:** header secreto (ex.: `x-cron-secret` comparado a `BILLING_CRON_SECRET`).
- **Evitar duplicidade:** `ON CONFLICT` + “guarda de execução” por competência.
- **A geração de faturas e a rotina de suspensão são rotinas distintas** (§3.8).

---

## 6. REGRAS DE PAGAMENTO

### 6.1 Fluxo oficial (manual)
1. Responsável realiza o Pix (chave + QR na área dele).
2. Responsável envia o **comprovante por WhatsApp**.
3. Administrador **confere o crédito no extrato bancário**.
4. Administrador localiza a mensalidade no painel.
5. Administrador **confirma** o pagamento.
6. O sistema registra a operação (`invoice_payments` + `billing_audit_log`) e atualiza a situação.

> **Regra inegociável:** o **envio do comprovante NÃO é confirmação de pagamento**. Somente a ação
> do administrador, após conferir o crédito, gera baixa. **[OBRIGATÓRIO]**

### 6.2 Campos da confirmação (interface admin)
Negócio · Competência · Valor esperado · Situação · Ação “Confirmar pagamento” · Observação ·
Dados do pagador (quando disponíveis) · **Data/hora (servidor)** · Administrador (sessão) ·
**Data do crédito** (opcional, campo separado).

### 6.3 Transacionalidade e concorrência **[OBRIGATÓRIO]**
- Confirmação **transacional**: inserir `invoice_payments` **e** atualizar
  `business_invoices.status='paid'`, `paid_at` **na mesma operação** (RPC `SECURITY DEFINER`
  com `SET search_path = public`, ou transação via pool).
- **Anti-duplo-clique/concorrência:** `UPDATE ... WHERE id = :id AND status <> 'paid'` (lock
  otimista) + **índice único parcial** (`UNIQUE (invoice_id) WHERE status='confirmed'`) +
  `pg_advisory_xact_lock` por `invoice_id`.
- **Idempotência:** repetir a confirmação **não altera** o resultado (retorna estado atual).
- **Data/hora da confirmação gerada no servidor.** **[OBRIGATÓRIO]**

### 6.4 Validação de valor e casos especiais **[APROVADO]**
| Caso | Tratamento (primeira versão) |
|---|---|
| **Valor confirmado** | **Deve ser igual** ao valor da fatura (`amount_cents`); a confirmação **valida** contra a fatura. |
| **Parcial** | **NÃO aceito.** Um valor inferior **não** altera a fatura para paga → **conferência manual**. |
| **Excedente** | Registrar para conferência; **não** quitar automaticamente; sinalizar em `notes`. |
| **Depósito não identificado/duvidoso** | **NÃO** considerado quitado apenas por haver comprovante; exige **conferência humana**. |
| **Duplicidade** | Bloqueada por índice único parcial + lock; repetição retorna o mesmo estado. |
| **Sem identificação suficiente** | Conferência manual com registro em `notes`. |
| **Confirmação incorreta** | **Estorno** (`status='reversed'`, `reversed_at`, `reversed_by`) + nova confirmação; **nunca** apagar. Auditoria obrigatória. |

---

## 7. REGRAS DE INADIMPLÊNCIA

### 7.1 Interpretação exata das datas (`America/Fortaleza`) **[APROVADO]**
- **Vencimento:** dia **10**. `due_date` é **`DATE`** (§3.5). A fatura fica `overdue` **após** o
  dia 10 (a partir do dia 11).
- **Tolerância:** até o **dia 15 (inclusive)**. **Não há suspensão antes do dia 16.**
- **Suspensão:** **a partir do dia 16** (00:00 local), se ainda `open/overdue`.
- Deve funcionar corretamente na **virada do mês e do ano**.

### 7.2 Situações da fatura
`open` (a vencer) · `overdue` (vencida) · `paid` · `exempt` (isenção justificada + auditoria) ·
`canceled` (cancelamento justificado + auditoria).

### 7.3 Rotina diária de inadimplência **[APROVADO]** **[PENDÊNCIA]**
- **Rotina diária protegida** que marca `overdue` e aplica a suspensão a partir do dia 16.
- **Idempotente**, **auditável** e **segura**; **separada** da geração de faturas (§3.8).
- **Antes de implementar**, verificar Vercel/Cron e limites (§3.8). Enquanto o cron não estiver
  confirmado, a rotina pode ser acionada por endpoint **protegido** (admin) ou por cron — decisão
  posterior.

### 7.4 Ação de suspensão (usa o ciclo de vida existente + preserva estado)
- Reaproveita `PATCH /businesses/:id/lifecycle` com `suspend` (grava `status='inactive'`,
  `lifecycle_state='suspended'`, `lifecycle_updated_at`, `lifecycle_reason`).
- **Antes de suspender**, gravar o **estado anterior** (§3.1.0/§4.7): `billing_prev_status`,
  `billing_prev_lifecycle_state`, `billing_prev_lifecycle_reason`; e registrar
  `billing_suspended_at` + `billing_suspension_reason`.
- **Nunca** sobrescrever/limpar o motivo anterior.
- **Não** suspender negócio já `deactivated`/`closed` (apenas marcar `overdue` e aguardar decisão
  humana) — a suspensão financeira só age quando a suspensão é **exclusivamente** por inadimplência.

### 7.5 Reativação **[APROVADO]** — exclusivamente manual
- **Não** implementar reativação automática após confirmação de pagamento.
- A reativação é feita **manualmente pelo administrador**, que decide com base no **estado anterior
  preservado**.
- Somente quando **todas** forem verdadeiras pode-se **recomendar** a reativação no painel:
  1. A suspensão foi causada **exclusivamente** pela inadimplência (`billing_suspended_at IS NOT NULL`
     e `lifecycle_state='suspended'`);
  2. O estado anterior permitia reativação;
  3. O pagamento correspondente foi **confirmado**;
  4. Não há outro impedimento administrativo.
- **Dúvida sobre o estado anterior → exigir intervenção manual** (nunca reativar às cegas).
- Ao reativar, **restaurar** o estado anterior a partir das colunas de preservação e **limpar** os
  marcadores de suspensão financeira. Tudo registrado na auditoria.

### 7.6 Prevenção de conflitos com operações administrativas
- Toda mudança de ciclo de vida deve **registrar origem** (admin × financeiro) na auditoria.
- A suspensão financeira é **idempotente** (não reaplica sobre já suspenso) e **não dispara** se
  `lifecycle_state <> 'active'`.

---

## 8. CONTROLE DE CICLO DE VIDA DOS NEGÓCIOS

### 8.1 Estruturas existentes (conforme repositório)
- `businesses.status ∈ {pending, active, inactive}` ([01_schema.sql#L57](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/01_schema.sql#L57)).
- Colunas de ciclo de vida adicionadas pela
  [04_lifecycle_closure.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/migrations/04_lifecycle_closure.sql):
  `lifecycle_state` (`active|suspended|deactivated|closed`), `lifecycle_updated_at`, `lifecycle_reason`.
- Endpoint `PATCH /api/businesses/:id/lifecycle`
  ([api/[...path].ts#L2490-L2534](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts#L2490-L2534))
  com `action ∈ {suspend, deactivate, close, reactivate}`.
- **Visibilidade pública:** `status='active'` → aparece; caso contrário, some da listagem
  ([#L2328](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts#L2328)) e o detalhe retorna 404
  ([#L2484](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts#L2484)).

### 8.2 Uso financeiro
- **Suspensão financeira** = `suspend` + **preservação do estado anterior** (§3.1.0/§4.7) +
  registro de origem financeira.
- **Reativação** = **manual** (§7.5), restaurando o estado anterior.
- **Não apagar/sobrescrever** o motivo anterior.

### 8.3 Verificação da migration 04 em produção **[PENDÊNCIA]**
Não foi possível validar ao vivo (integração Supabase indisponível). **Procedimento exato**
(nenhum destrutivo), a executar **antes da implementação**:
1. No **Supabase → SQL Editor** (ou via MCP “Supabase Tem Aki”, `read_only=true`):
   ```sql
   select column_name, data_type
   from information_schema.columns
   where table_schema = 'public' and table_name = 'businesses'
   order by ordinal_position;
   ```
   Confirmar `lifecycle_state`, `lifecycle_updated_at`, `lifecycle_reason`.
2. Conferir a constraint:
   ```sql
   select conname from pg_constraint
   where conrelid = 'public.businesses'::regclass
     and conname = 'businesses_lifecycle_state_check';
   ```
3. Conferir em `profiles` a coluna `status` (migration 04 também a adiciona).
**Sem essa confirmação, a suspensão financeira não deve ser implementada.**

---

## 9. FLUXO DE LINKS PRIVADOS E SESSÕES

### 9.1 Geração do link (admin)
- Criar link → **token** com `randomBytes(32).toString('base64url')` (**256 bits** — padrão
  [generateShareToken](file:///c:/Projetos/Tem_Aki_no_Bairro/server/statistics.ts#L439-L444)).
- Armazenar **somente** `hashShareToken(token)` = SHA-256 hex
  ([statistics.ts#L443-L444](file:///c:/Projetos/Tem_Aki_no_Bairro/server/statistics.ts#L443-L444)).
- **Token exibido uma única vez** (na resposta da criação). Obrigatório **copiar** o link.
- Vinculado a **um único negócio**; **nunca** usar ID/sequência como autenticação.
- Admin pode: criar, copiar, ver `created_at`, ver `last_access_at`, **revogar** (`revoked_at`),
  gerar **novo** link após revogação.

### 9.2 Troca do token por sessão
1. Responsável abre `…/financeiro/<token>`.
2. O **backend** valida o token (por hash; **404** se inexistente; **410** se revogado/expirado).
3. O backend cria uma **sessão opaca** (`randomBytes`, hash em `business_payment_sessions`).
4. Envia a sessão em **cookie `HttpOnly; Secure; SameSite=Lax`** (`Path=/`).
5. Redireciona para **URL limpa** (`/financeiro/painel`), **sem** o token.
6. Consultas seguintes usam **apenas** o cookie de sessão.

> **Proibido:** manter o token em `localStorage`, `sessionStorage` ou parâmetros persistentes de URL.
> O backend identifica o negócio **pela sessão**, **nunca** por `business_id` do navegador.

### 9.3 Segurança da sessão **[APROVADO]**
- **Geração:** token de sessão criptograficamente seguro (≥ 256 bits).
- **Armazenamento:** **hash** (SHA-256) no banco.
- **Expiração por inatividade:** **30 minutos** (`last_seen_at + 30 min`).
- **Tempo máximo absoluto:** **30 dias** (`abs_expires_at`).
- **Renovação deslizante controlada:** atualizar `last_seen_at` a cada acesso válido, **sem**
  rotacionar a sessão a cada requisição.
- **Rotação:** somente em **novo processo de troca de link** ou **emissão de nova credencial**.
- **Revogação:** por sessão e **por link** (revogar o link invalida **todas** as sessões dele:
  `UPDATE sessions SET revoked_at = now() WHERE link_id = :id`).
- **Relação:** `negócio → link → sessões` (sessão carrega `business_id`).
- **CSRF:** cookie `SameSite=Lax` + **header customizado** (ex.: `X-Finance-Csrf`) nas escritas +
  validação de **mesmo origin** no backend. (§13.4)
- **Rate limiting:** tabela própria `billing_rate_limits` (§3.7/§4.7.1) no endpoint de troca de
  sessão; bloqueio temporário ao exceder.
- **Proteção contra tentativas repetidas:** limite + backoff; token de 256 bits inviabiliza
  adivinhação.
- **Cabeçalhos obrigatórios** na rota que recebe o token e nas respostas da área:
  - `Cache-Control: no-store`
  - `Referrer-Policy: no-referrer`
  - `X-Robots-Tag: noindex, nofollow`
- **Sem** analytics/scripts de terceiros na rota do token. **[OBRIGATÓRIO]**

### 9.4 Limitação de segurança (deve constar na documentação)
O link é uma credencial **bearer**: **quem possuir o link acessa os dados daquele negócio**
enquanto ele for válido. Portanto, **o sistema não comprova identidade ou propriedade legal do
responsável**. Essa limitação deve ser **expressa** e comunicada ao administrador (que entrega o
link por canal privado — WhatsApp).

### 9.5 Detalhe de integração (importante) **[PENDÊNCIA]**
O interceptor global de [api.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/src/services/api.ts#L29-L45)
faz **redirect para `/login` em HTTP 401**. Como o fluxo público do financeiro **não** usa o login
admin, as rotas públicas do financeiro devem **evitar 401** (usar `403/404/410`) **ou** o frontend
deve usar uma **instância/`fetch` separada** sem esse interceptor. **Recomendação:** instância
dedicada para o financeiro público + respostas `404/410` no backend. **Verificar o comportamento
real do interceptor** antes da implementação.

---

## 10. ÁREA FINANCEIRA DO RESPONSÁVEL

### 10.1 Conteúdo (somente leitura)
Nome do negócio · Valor mensal **R$ 20,00** · Competência atual · Vencimento · Situação financeira ·
**Chave Pix** · **QR Code Pix válido (BR Code/EMV)** · Orientações de pagamento ·
Botão **“Enviar comprovante no WhatsApp”** · **Histórico** de mensalidades e pagamentos.

### 10.2 Mensagem do WhatsApp (preparada)
Deve conter: **nome do negócio**, **competência**, **valor** e **identificador da mensalidade**
(quando houver). Reaproveitar `buildWhatsAppLink`
([businessLocation.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/src/lib/businessLocation.ts)).

### 10.3 Regras
- **Somente leitura:** sem alteração cadastral e **sem** confirmação de pagamento pelo responsável.
  **[APROVADO]**
- **Histórico isolado:** nunca exibir dados de outros negócios (garantido pela sessão no servidor).
- **QoS/PWA:** responsiva, adequada ao PWA, botões altos (52–56px) e tokens de design existentes.
- **Comprovante:** o sistema **não armazena o arquivo** do comprovante na primeira versão.
- **Erros/estados vazios/indisponibilidade** tratados (§17.14).

### 10.4 QR Code / BR Code **[APROVADO]** **[OBRIGATÓRIO]**
- **O QR deve ser um BR Code/EMV Pix válido** (payload EMV com **CRC16**), **não** um QR genérico.
- **Payload** montado a partir de `billing_settings` (chave, titular, cidade) e do valor/ID da
  fatura; **implementação preferencialmente client-side** (§3.6).
- **Não afirmar** confirmação/identificação automática de competência; o responsável deve informar
  os dados do pagamento **quando possível**.
- **Testes automatizados** de payload e CRC16 (§16).
- **Sem biblioteca de QR no projeto** hoje → a **dependência final** é **[DECISÃO FUTURA]** (§19),
  devendo ser **leve e mantida**.

---

## 11. PAINEL ADMINISTRATIVO

### 11.1 Integração
- Novo item **“Financeiro”** no [AdminLayout.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/layouts/AdminLayout.tsx#L14-L21),
  **sem** painel paralelo.

### 11.2 Funcionalidades
- **Configuração:** chave Pix (tipo, chave, titular, cidade), parâmetros, instruções.
- **Mensalidades:** listar/criar/gerenciar; **gerar competência** (idempotente).
- **Confirmação manual** de pagamento (ver §6).
- **Registro** de informações da transação (pagador, txid, observação, data/hora, admin).
- **Inadimplência:** controle e **suspensão/reativação manual** de visibilidade.
- **Links individuais:** criar, copiar, ver criação/último acesso, revogar, gerar novo.
- **Histórico financeiro por negócio.**
- **Relatório financeiro geral** (§12).

### 11.3 Menu/rotas admin propostas
`/admin/financeiro` (visão geral + relatório) · `/admin/financeiro/mensalidades` ·
`/admin/financeiro/links` · `/admin/financeiro/configuracoes`.

---

## 12. RELATÓRIO FINANCEIRO GERAL

### 12.1 Visão geral (indicadores)
Total arrecadado no período · **nº de negócios pagantes** · **nº de mensalidades pendentes** ·
**nº de mensalidades vencidas** · **nº de negócios suspensos por inadimplência** · **total a receber**.
**Diferenciar claramente** valores **recebidos** × **previstos**.

### 12.2 Relatório detalhado (campos × origem)
| Campo | Origem |
|---|---|
| Nome do negócio | `businesses.name` |
| Competência | `business_invoices.competence` |
| Situação | `business_invoices.status` (+ atraso calculado) |
| Valor devido | `business_invoices.amount_cents` |
| Valor recebido | `invoice_payments.amount_cents` (`status='confirmed'`) |
| Data/hora da confirmação | `invoice_payments.confirmed_at` |
| Data do crédito bancário (quando houver) | `invoice_payments.credit_date` |
| Nome do pagador (quando identificável) | `invoice_payments.payer_name` |
| Identificador Pix/txid | `invoice_payments.pix_txid` |
| Administrador responsável | `invoice_payments.confirmed_by` → `profiles` |

### 12.3 Filtros
Mês/período · Negócio · Situação · Competência. (Período reutiliza helpers de
[statistics.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/statistics.ts).)

### 12.4 Exportação (primeira versão)
- **CSV compatível com Excel** (gerado no frontend a partir dos dados da API — **sem dependência**).
- **Impressão do navegador → PDF**, reutilizando o padrão de
  [SharedReport.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/pages/SharedReport.tsx)
  (`window.print()` + classes `print:*` do [AdminLayout.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/layouts/AdminLayout.tsx)).
- **Não instalar** libs de PDF/Excel sem necessidade demonstrada.
- **Permissões:** acesso **exclusivamente admin**; **nunca** público.

### 12.5 Reuso de UI
Aproveitar [StatisticsUI.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/components/statistics/StatisticsUI.tsx)
(`MetricCard` etc.) para cartões de total e a estrutura de página de relatório já existente.

---

## 13. SEGURANÇA E PRIVACIDADE

### 13.1 `service_role`
Toda leitura/escrita financeira via `getSupabaseAdmin()`. **Nenhuma** exposição de `service_role`
ao frontend. RLS habilitada nas novas tabelas **sem policies públicas** (padrão
`business_report_shares`); o acesso só ocorre pelo backend.

### 13.2 Autorização no backend
Toda autorização é verificada no servidor. **A segurança não pode depender do React.** **[OBRIGATÓRIO]**

### 13.3 Separação de superfícies e proteção contra IDOR
- **Admin:** `requireAuth` + `requireRole(['admin'])`.
- **Responsável:** sessão por cookie, derivada do link; **somente leitura**.
- **IDOR:** o negócio é obtido **da sessão**, **nunca** de `business_id` do cliente.
  **Não** usar `business_id` fornecido pelo navegador como prova de autorização. **[OBRIGATÓRIO]**

### 13.4 CSRF e validação de origem
- Cookie `SameSite=Lax` + validação de **mesmo origin** + **header customizado** nas escritas.
- **Controle de origem da requisição:** validar **`Origin`** e metadados **`Sec-Fetch-*`** quando
  disponíveis. **[APROVADO]**

### 13.5 SQL injection / validação de entradas
Usar sempre o client Supabase (parametrizado); validar UUIDs (`isValidUuid`), formatos
(`competence`), métodos e tipos. Sem SQL concatenado.

### 13.6 Rate limiting / anti-bruteforce **[APROVADO]**
- Solução **própria**, **sem serviço externo pago**: tabela `billing_rate_limits` (§4.7.1) com
  **incremento atômico**.
- Definir: **limite de tentativas**, **janela**, **bloqueio temporário**, **expiração dos registros**,
  **proteção contra concorrência** e **origem por hash/HMAC do IP** (§3.7).
- **Proibido** armazenar IP em texto puro sem necessidade justificada.
- Token de 256 bits inviabiliza adivinhação; o limite protege contra abuso/DoS.

### 13.7 Exposição de dados
- **Chave Pix:** apenas na área autorizada; **nunca** em endpoint/página pública. **[OBRIGATÓRIO]**
- **Dados financeiros:** apenas admin e sessão do próprio negócio.
- **Tokens:** só hash no banco; token em claro só na criação (1x) e no link entregue.
- **Logs:** **sem PII** e **sem segredos**.

### 13.8 Auditoria **[OBRIGATÓRIO]**
`billing_audit_log` registra: criação de mensalidade, alteração de situação, **confirmação de
pagamento**, cancelamento, **revogação/geração de link**, **suspensão/reativação**, alteração de
configurações Pix — com **ator, data/hora, entidade e motivo**.

### 13.9 Retenção e exclusão
- Histórico financeiro **preservado** (append-only).
- **Negócio com histórico financeiro não deve ser excluído fisicamente** — usar `closed`
  (padrão já existente de encerramento seguro).

---

## 14. ENDPOINTS PROPOSTOS

> Nenhum endpoint será criado nesta fase. Todos sob o **dispatcher único** (`api/[...path].ts`),
> recurso `billing`. Padrões de resposta: `{ success, data | message }`
> ([http.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/http.ts)).
> **Separação obrigatória:** endpoints **públicos de troca de token** ≠ endpoints **autenticados**
> da área financeira (§3.10).

### 14.1 Administrativos (auth: `Bearer` admin)
| Método | Caminho | Autoriz. | Parâmetros / Corpo | Resposta | Validações / Erros |
|---|---|---|---|---|---|
| GET | `/api/billing/settings` | admin | — | `{settings}` | 200 |
| PUT | `/api/billing/settings` | admin | `pix_key_type, pix_key, pix_holder_name, pix_holder_city, instructions` | `{settings}` | 400 inválidos; 403 |
| GET | `/api/billing/invoices` | admin | `competence?, status?, businessId?, limit, offset` | lista + totais | 400 |
| POST | `/api/billing/invoices/generate` | admin | `{ competence }` | `{inserted, skipped}` | 400 formato; **idempotente** |
| POST | `/api/billing/invoices/:id/confirm` | admin | `{ amount_cents, payer_name?, pix_txid?, credit_date?, notes? }` | `{invoice, payment}` | 400/404; **validate amount = fatura**; 409 se já paga |
| POST | `/api/billing/invoices/:id/waive` | admin | `{ reason }` | `{invoice}` | 400/404 |
| POST | `/api/billing/invoices/:id/cancel` | admin | `{ reason }` | `{invoice}` | 400/404 |
| POST | `/api/billing/payments/:id/reverse` | admin | `{ reason }` | `{payment}` | 400/404 |
| POST | `/api/billing/invoices/:id/apply-suspension` | admin | `{ reason? }` | `{business}` | 409 se inelegível; **preserva estado** |
| POST | `/api/billing/invoices/:id/reactivate` | admin | — | `{business}` | 409 se origem não-financeira; **manual** |
| GET | `/api/billing/report` | admin | `from?, to?, competence?, status?, businessId?` | `{summary, rows}` | 400 |
| GET | `/api/billing/links` | admin | `businessId?` | lista (sem token) | 400 |
| POST | `/api/billing/links` | admin | `{ business_id, expires_in_days? }` | `{ ...meta, token, path }` | 400/404; **token 1x** |
| DELETE | `/api/billing/links/:id` | admin | — | `{ revoked: true }` | 404; **invalida sessões** |
| POST | `/api/billing/overdue/run` | admin (ou cron, §5.6/§7.3) | `{ competence? }` | `{checked, suspended}` | **idempotente**; **[PENDÊNCIA]** cron |

### 14.2 Públicos (página do responsável — separados dos administrativos)
| Método | Caminho | Auth | Corpo/Params | Resposta | Erros |
|---|---|---|---|---|---|
| POST | `/api/billing/public/session` | token no corpo | `{ token }` | seta cookie; `{ businessLite }` | 400; **404** inválido; **410** revogado/expirado; **429** rate limit |
| GET | `/api/billing/public/summary` | cookie | — | `{business, invoiceAtual, historico, pix:{key,holder,brcode}, instructions}` | **403** sem sessão |
| POST | `/api/billing/public/logout` | cookie | — | `{ ok: true }` | 403 |

**Observações:** evitar `401` nas rotas públicas (interceptor — §9.5). Cabeçalhos
`no-store`/`no-referrer`/`noindex` nas rotas do token e da área. `Origin`/`Sec-Fetch-*` val/troca
de sessão. Nomes finais: **recurso `billing`** com **caminho frontend `/financeiro/*`** (§3.10).

---

## 15. ESTRATÉGIA DE MIGRATIONS

- **Nova migration aditiva e idempotente:** `supabase/migrations/05_billing_module.sql`
  (padrão de [04_lifecycle_closure.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/migrations/04_lifecycle_closure.sql):
  `add column if not exists`, `create table if not exists`, `create index if not exists`,
  `DO $$ ... if not exists (...) $$`).
- **A migration 05 deve contemplar:**
  - Tabelas §4.1–§4.6 e **`billing_rate_limits`** (§4.7.1);
  - **Colunas de estado anterior** em `businesses` (§4.7) — `billing_*`;
  - `due_date` como **`DATE`** (§3.5) e `credit_date` **`DATE`** em `invoice_payments`;
  - **FK composta** `(invoice_id, business_id)` + `UNIQUE (id, business_id)` (§3.4);
  - **Índice único parcial** `UNIQUE (invoice_id) WHERE status='confirmed'` (§4.3);
  - RLS habilitada **sem policies públicas** nas tabelas novas.
- **Aplicação:** **manual** no **Supabase SQL Editor** (mesmo rito das migrations anteriores).
- **Pré-requisito:** confirmar a migration 04 aplicada (§8.3).
- **Backup/rollback:** exigir **dump lógico** e **snapshot** antes de aplicar; incluir bloco de
  reversão comentado (padrão da migration 04).
- **Nada é aplicado nesta fase.**

---

## 16. ESTRATÉGIA DE TESTES

1. **Migrations idempotentes:** reaplicar 05 sem erro (padrão de [supabase/tests](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/tests)).
2. **Geração de mensalidades:** gerar 2× a mesma competência → **sem duplicidade** (UQ); empresa
   criada no mês → **primeira cobrança na competência seguinte**.
3. **Confirmação de pagamento:** concorrência/duplo clique → **1 quitação**; repetição idempotente;
   **valor ≠ fatura → não quita**.
4. **Vencimento/inadimplência:** simular dia 10/15/16 (e virada de mês/ano) no fuso → transições corretas.
5. **Ciclo de vida:** suspensão financeira **preserva** o estado anterior; **reativação manual**;
   empresa inativa por outro motivo **não** é tratada como inadimplência.
6. **Integridade relacional:** tentar gravar pagamento com `business_id` ≠ empresa da fatura →
   **bloqueado pela FK composta**.
7. **Link/sessão:** token válido cria sessão; revogado → 410; link revogado invalida sessões;
   cookie `HttpOnly/Secure/SameSite`; **inatividade 30 min** e **máximo 30 dias**; `no-store`.
8. **Rate limiting:** exceder tentativas → **bloqueio temporário**; incremento atômico sob concorrência;
   **sem IP em texto puro**.
9. **QR Code Pix:** **testes do payload EMV e do CRC16** (§3.6).
10. **Segurança:** IDOR (acessar outro negócio com sessão própria → negado); **CSRF**; `Origin`/`Sec-Fetch-*`.
11. **Relatório:** totais e filtros conferem com os lançamentos.
12. **Erros/estados vazios** (§17.14) tratados.
13. **E2E manual em Preview** antes de produção.

---

## 17. PLANO DE IMPLEMENTAÇÃO (fases pequenas, testáveis e reversíveis)

| Fase | Objetivo | Conclusão (critério) |
|---|---|---|
| **F3** | Migration 05 (tabelas, FK composta, `due_date DATE`, colunas `billing_*`, rate limits) | Migration idempotente reaplicável sem erro |
| **F4** | Backend admin: settings + invoices (gerar/listar) | Gerar competência idempotente OK |
| **F5** | Backend admin: confirmação manual (integral) + isenção/cancelamento/estorno | Confirmação única, transacional e validada |
| **F6** | Backend admin: links + auditoria | Criar/revogar link; auditoria gravando |
| **F7** | Backend público: sessão por cookie + summary + rate limit + headers + `Origin`/`Sec-Fetch` | Cookie seguro; 410 revogado; 429; no-store |
| **F8** | Frontend: área do responsável + QR Code (payload/CRC16) + botão “Financeiro” | Área só-leitura; histórico isolado; QR válido |
| **F9** | Frontend admin: configurações, mensalidades, links | Operações via painel |
| **F10** | Relatório geral + exportação CSV/impressão | Indicadores e filtros corretos |
| **F11** | Rotina de inadimplência + suspensão (preserva estado) + reativação manual | Regras §7/§8 aplicadas |
| **F12** | Testes E2E + hardening + documentos legais (R$20) | Aceite §20 |

Cada fase é **reversível** (migration aditiva; frontend isolado; sem alterar o que já funciona).

### 17.14 Tratamento de erros e estados **[OBRIGATÓRIO]**
A implementação deve contemplar **tratamento de erros**, **estados vazios** e **indisponibilidade
temporária** (mensagens adequadas, sem vazar detalhes internos).

---

## 18. RISCOS TÉCNICOS

### 18.1 Riscos
1. **Migration 04 não confirmada em produção** (bloqueia suspensão) — §8.3. **[PENDÊNCIA]**
2. **Sem rate limit** hoje → mitigado por `billing_rate_limits` (§13.6).
3. **Sem trilha de auditoria genérica** — mitigada por `billing_audit_log`.
4. **Conflito de ciclo de vida** entre suspensão financeira e estados administrativos — §7.6;
   mitigado por **preservação do estado anterior** (§4.7).
5. **Ausência de libs de PDF/Excel/QR** — decisão de dependências (§19).
6. **Interceptor de 401** no frontend pode interferir no fluxo público — §9.5. **[PENDÊNCIA]**
7. **Divergência de valor nos Termos (R$25)** — **resolvida** (§3.11): documentos legais alinhados a R$ 20,00.
8. **Pagamentos sem identificação/divergentes** — resolvidos por **conferência humana** (§6.4).
9. **Fuso horário** — `America/Fortaleza` em toda a régua; `due_date` como `DATE`.

### 18.2 Limitações encontradas
- **Integração Supabase indisponível** → banco de produção **não validado ao vivo**.
- Sem confirmação de que a **migration 04** está aplicada.
- Sem confirmação dos recursos/limites de **Cron** da Vercel.

### 18.3 Validação a executar antes da implementação
Ver §8.3 (consultas de catálogo somente leitura) e §3.8 (Vercel/Cron). Enquanto não confirmadas,
**não** codificar suspensão/reativação nem presumir colunas/rotinas existentes.

---

## 19. ITENS QUE AINDA DEPENDEM DE DECISÃO FUTURA **[DECISÃO FUTURA]**

> As decisões comerciais (**§2**) e as decisões técnicas da Fase 2.1 (**§3.x**) estão **aprovadas**
> e **não** são tratadas como pendentes. Restam apenas os itens abaixo:

1. **Dependência de QR Code** definitiva (biblioteca leve/mantida, client-side) — escolha e teste. (§3.6/§10.4)
2. **Persistência do estado anterior:** colunas `billing_*` em `businesses` **ou** tabela dedicada
   `business_billing_holds`. (§4.7)
3. **Parâmetros do rate limit:** limite exato, janela e duração do bloqueio. (§3.7/§13.6)
4. **Rotina agendada (Cron):** implantar agora ou manter acionamento protegido até segunda ordem —
   depende da verificação da Vercel. (§3.8/§5.6/§7.3)
5. **Nas respostas do relatório:** formato exato do CSV (separador/colunas). (§12.4)
6. **Fase dos documentos legais:** valor atualizado para **R$ 20,00** (**concluído**); permanece apenas a revisão jurídica formal dos textos. (§3.11)

---

## 20. CRITÉRIOS DE ACEITE **[ATUALIZADO]**

- [ ] Migration 05 **idempotente** e reversível; produção validada antes (migration 04 confirmada).
- [ ] Geração de competência **sem duplicidade** (`UNIQUE (business_id, competence)`).
- [ ] **Empresa cadastrada no mês** → primeira cobrança na **competência seguinte** (sem rateio/retroatividade).
- [ ] Confirmação manual **transacional**, **sem duplo lançamento**; **valor = fatura**; correção por **estorno**.
- [ ] **Sem pagamentos parciais**; depósito divergente/não identificado **não quita** automaticamente.
- [ ] **Comprovante ≠ pagamento**: nenhum fluxo trata comprovante como baixa.
- [ ] **Integridade relacional**: FK composta impede pagamento de empresa ≠ empresa da fatura.
- [ ] **`due_date` como `DATE`**; campo **separado** para data do crédito bancário; confirmação no **servidor**.
- [ ] **Suspensão preserva o estado anterior** (status/lifecycle/motivo) e **reativação é manual**.
- [ ] Regras de data corretas em `America/Fortaleza` (15/20/21), inclusive virada de mês/ano.
- [ ] Link: token **256 bits**, **só hash** no banco, **1x** exibido; revogação invalida sessões.
- [ ] Sessão: inatividade **30 min**, máximo **30 dias**, renovação deslizante; cookie
      `HttpOnly/Secure/SameSite`; `Cache-Control: no-store`, `Referrer-Policy: no-referrer`,
      `X-Robots-Tag: noindex, nofollow`.
- [ ] **Rate limiting próprio** (tabela atômica), **sem IP em texto puro**; `Origin`/`Sec-Fetch-*` validados.
- [ ] **QR Code Pix BR Code/EMV válido** com **CRC16** e **testes** de payload e CRC.
- [ ] Autorização **só no servidor**; **sem IDOR**; negócio vem da sessão.
- [ ] Área do responsável **somente leitura**, **histórico isolado**, botão WhatsApp.
- [ ] Botão “Financeiro” no cabeçalho **entre Voltar e Favoritos** (site e PWA).
- [ ] Painel admin com Financeiro; **relatório geral** com indicadores, filtros e exportação
      (CSV + impressão) — **exclusivamente admin**.
- [ ] Auditoria registrando as operações de §13.8, **sem segredos/PII**.
- [ ] Tratamento de **erros, estados vazios e indisponibilidade** (§17.14).
- [ ] Funcionamento atual do app e do painel **preservado**.

---

## 21. DECISÕES APROVADAS E PENDÊNCIAS PARA IMPLEMENTAÇÃO

Esta seção consolida, em um só lugar, **o que está decidido**, **o que é requisito obrigatório**,
**o que permanece pendente de verificação** e **o que depende de decisão futura**.

### 21.1 Decisões aprovadas (revisão Fase 2.1)
| # | Decisão aprovada | Seção técnica |
|---|---|---|
| D1 | Reativação **exclusivamente manual**, preservando o **estado anterior** | §3.1.0, §4.7, §7.5, §8.2 |
| D2 | Empresa cadastrada no mês → **cobrança na competência seguinte** | §3.2, §5.4 |
| D3 | **Sem pagamentos parciais**; quitação integral em uma confirmação | §3.3, §4.3, §6.4 |
| D4 | **Integridade** pagamento↔fatura↔empresa por **FK composta** | §3.4, §4.2, §4.3, §4.8 |
| D5 | **`due_date` como `DATE`** + campo **separado** para crédito bancário | §3.5, §4.2, §4.3, §7.1 |
| D6 | **QR Code Pix BR Code/EMV válido** (CRC16), client-side, leve | §3.6, §10.4, §16.9 |
| D7 | **Rate limiting próprio** (DB atômico), IP por **hash/HMAC** | §3.7, §4.7.1, §13.6 |
| D8 | **Geração on-demand idempotente** + **rotina diária de inadimplência** separada | §3.8, §5.3, §5.6, §7.3 |
| D9 | **Sessão:** inatividade **30 min**, máximo **30 dias**, renovação deslizante | §3.9, §4.5, §9.3 |
| D10 | **Rotas:** `/financeiro/*` (front) × `/api/billing/*` (back), separadas | §3.10, §14 |
| D11 | **Documentos legais:** etapa obrigatória e separada antes do lançamento | §3.11, §13 |

### 21.2 Requisitos técnicos obrigatórios
- Administrador é o **único** a confirmar pagamentos (§6.1/§13.3).
- **Comprovante ≠ pagamento confirmado** (§6.1).
- Confirmação registrada em **trilha de auditoria** (§13.8).
- **Valor confirmado validado contra o valor da fatura** (§6.4).
- **Data de confirmação gerada no servidor** (§3.5/§6.3).
- **Identificação do administrador** responsável registrada (§4.3/§13.8).
- Cada pagamento **vinculado à fatura correta** (§3.4/§4.3).
- Uma empresa **não** consulta dados de outra (§13.3).
- Área do responsável **somente leitura** (§10.3).
- Chave Pix exibida **apenas** em área privada autorizada (§4.1/§13.7).
- Revogação do link **impede novos acessos** (§9.1/§9.3).
- Cabeçalhos de segurança (`no-store`, `Referrer-Policy`, noindex) (§9.3).
- **Sem analytics de terceiros** na rota de troca de token (§9.3).
- **Tratamento de erros, estados vazios e indisponibilidade** (§17.14).

### 21.3 Pendências de verificação (produção/infra)
| # | Pendência | Seção |
|---|---|---|
| P1 | Confirmar se a **migration 04** foi aplicada em produção | §8.3, §18.1 |
| P2 | Confirmar **colunas/estruturas** existentes no banco de produção | §8.3 |
| P3 | Confirmar **recursos e limites de Cron Jobs** do plano Vercel | §3.8, §5.6 |
| P4 | Definir e testar a **dependência de QR Code** | §3.6, §10.4, §19 |
| P5 | Verificar o **interceptor global de 401** no fluxo público | §9.5 |
| P6 | Confirmar a **estratégia final de rate limiting** (parâmetros) | §13.6, §19 |
| P7 | **Atualizar e revisar os documentos legais** antes do lançamento | §3.11 |

### 21.4 Itens que dependem de decisão futura
Ver **§19** (dependência de QR; persistência do estado anterior; parâmetros do rate limit;
cron; formato do CSV; fase dos documentos legais).

### 21.5 Critérios de aceitação
Ver **§20** (atualizados na Fase 2.1).

### 21.6 Matriz de rastreabilidade — decisão aprovada → seção técnica
| Decisão | Requisito | Onde está detalhada |
|---|---|---|
| D1 | Reativação manual + estado anterior | §3.1.0 · §4.7 · §7.4 · §7.5 · §8.2 · §20 |
| D2 | Cadastro no mês → competência seguinte | §3.2 · §5.2 · §5.4 · §20 |
| D3 | Sem parciais | §3.3 · §4.3 · §4.9 · §6.4 · §20 |
| D4 | FK composta | §3.4 · §4.2 · §4.3 · §4.8 · §14.1 · §15 · §20 |
| D5 | `due_date` DATE + crédito separado | §3.5 · §4.2 · §4.3 · §6.3 · §7.1 · §12.2 · §20 |
| D6 | QR BR Code/EMV + CRC16 | §3.6 · §10.4 · §16.9 · §19 · §20 |
| D7 | Rate limit próprio/DB + IP hash | §3.7 · §4.7.1 · §13.6 · §16.8 · §20 |
| D8 | On-demand idempotente + rotina diária | §3.8 · §5.3 · §5.6 · §7.3 · §17(F11) · §20 |
| D9 | Sessão 30 min / 30 dias deslizante | §3.9 · §4.5 · §9.3 · §16.7 · §20 |
| D10 | Rotas `/financeiro` × `/api/billing` | §3.10 · §14 · §20 |
| D11 | Documentos legais (etapa separada) | §3.11 · §13 · §19 · §21.3(P7) |

---

# RELATÓRIO DE ENTREGA (FASE 2.1)

### 1. Branch e HEAD (antes e depois)
- **Antes:** branch `restore_main` · HEAD `1fdd22235d2f8d987f72976bbc1d87e1e8804acb`.
- **Depois:** branch `restore_main` · HEAD `1fdd22235d2f8d987f72976bbc1d87e1e8804acb` — **inalterados**.

### 2. `git status --short` (antes e depois)
Antes e depois **idênticos** (apenas a revisão do documento indicado; nenhum outro arquivo novo):
```
 M twa/gradle.properties
?? AUDITORIA_FASE_FINANCEIRA_1.md
?? AUDITORIA_MODULO_FINANCEIRO_FASE_1.md
?? ESPECIFICACAO_TECNICA_MODULO_FINANCEIRO.md
?? releases/
```

### 3. Documento revisado
[ESPECIFICACAO_TECNICA_MODULO_FINANCEIRO.md](file:///c:/Projetos/Tem_Aki_no_Bairro/ESPECIFICACAO_TECNICA_MODULO_FINANCEIRO.md)
(caminho: `C:\Projetos\Tem_Aki_no_Bairro\ESPECIFICACAO_TECNICA_MODULO_FINANCEIRO.md`).

### 4. Seções modificadas
- **Cabeçalho** (identificação Fase 2.1 + legenda de marcações).
- **§1** (resumo executivo + subseção 1.1 das decisões incorporadas).
- **§2** (tabela de decisões: incluída reativação manual e “sem parciais”; “cadastro no mês → competência seguinte”).
- **§3** (novos §3.1.0, §3.4, §3.5, §3.6, §3.7, §3.8, §3.9, §3.10, §3.11; princípios atualizados).
- **§4** (FK composta; `due_date` DATE; `credit_date`; índice único parcial; §4.7 colunas de estado; §4.7.1 rate limits; §4.8/§4.9).
- **§5** (on-demand aprovado; §5.4 cadastro no mês; §5.5/§5.6).
- **§6** (validação de valor; sem parciais; §6.4).
- **§7** (datas DATE; §7.3 rotina diária; §7.4 preservação; §7.5 reativação manual; §7.6).
- **§8** (uso financeiro + preservação; §8.3 mantida).
- **§9** (política de sessão aprovada; CSRF/Origin; §9.5 pendência).
- **§10** (QR/BR Code com CRC16 e critérios).
- **§12.2** (campo `credit_date`).
- **§13** (IDOR; CSRF/Origin; rate limit próprio).
- **§14** (endpoints: confirmação validando valor; suspensão/reativação manual; `overdue/run`).
- **§15** (migration 05: FK composta, DATE, colunas `billing_*`, rate limits, índice parcial).
- **§16** (testes: integridade, rate limit, CRC16, cadastro no mês).
- **§17** (plano ajustado + §17.14).
- **§18** (riscos/limitações).
- **§19** (reescrito: apenas decisões futuras remanescentes).
- **§20** (critérios de aceite atualizados).
- **§21** (**nova seção** — decisões aprovadas, requisitos, pendências, matriz de rastreabilidade).
- **RELATÓRIO DE ENTREGA** (atualizado).

### 5. Decisões incorporadas
D1–D11 (§21.1): reativação manual com preservação de estado; cadastro no mês → competência
seguinte; sem parciais; FK composta; `due_date DATE` + crédito separado; QR BR Code/EMV com CRC16;
rate limit próprio com IP por hash; geração on-demand idempotente + rotina diária separada;
sessão 30 min/30 dias deslizante; rotas `/financeiro` × `/api/billing`; documentos legais como etapa
separada.

### 6. Pendências que continuam sem validação
P1–P7 (§21.3): migration 04 em produção; colunas em produção; Cron da Vercel; dependência de QR;
interceptor de 401; parâmetros finais do rate limit; atualização/revisão dos documentos legais.

### 7. Nenhum código modificado
**Confirmado.** Nenhum arquivo de código/`ts`/`tsx`/`sql`/config foi criado ou alterado. A única
alteração foi **este documento de especificação**.

### 8. Nenhum SQL ou migration executado
**Confirmado.** Nenhum SQL de escrita, nenhuma migration criada ou aplicada, nenhuma operação no
Supabase.

### 9. Nenhum commit, push ou deploy
**Confirmado.**

### 10. Arquivos preexistentes preservados
**Confirmado.** `twa/gradle.properties`, `releases/`,
[AUDITORIA_FASE_FINANCEIRA_1.md](file:///c:/Projetos/Tem_Aki_no_Bairro/AUDITORIA_FASE_FINANCEIRA_1.md)
e [AUDITORIA_MODULO_FINANCEIRO_FASE_1.md](file:///c:/Projetos/Tem_Aki_no_Bairro/AUDITORIA_MODULO_FINANCEIRO_FASE_1.md)
foram **integralmente preservados**.

---

**FIM DA FASE 2.1.** Não iniciar a Fase 3. A implementação somente poderá começar após a
apresentação deste documento revisado e sua **aprovação expressa** pelo responsável pelo projeto.
