# TEM AKI NO BAIRRO — MÓDULO FINANCEIRO
## FASE 1 — Auditoria técnica completa e READ-ONLY

> **Natureza desta entrega:** exclusivamente **investigação, documentação e recomendação**.
> Nenhum arquivo do projeto foi alterado. Nenhum SQL de escrita foi executado no banco.
> Nenhuma migration foi aplicada. Não houve commit, push nem deploy.
>
> **Único artefato produzido:** este relatório (arquivo novo, não rastreado pelo Git).
> O relatório da auditoria anterior — [AUDITORIA_FASE_FINANCEIRA_1.md](file:///c:/Projetos/Tem_Aki_no_Bairro/AUDITORIA_FASE_FINANCEIRA_1.md) —
> foi **integralmente preservado** e **não** foi modificado.
>
> **Diferença de premissas (importante):** esta especificação **substitui** parte das premissas
> da auditoria anterior. A anterior partia de “associados com conta” e de confirmação
> **automática** por provedor de pagamento (Asaas / Mercado Pago). A especificação atual
> define: **administrador único**, **associados sem conta/segmento de login**,
> **acesso por LINK PRIVADO individual**, **confirmação MANUAL por Pix** e **relatório
> financeiro geral**. O modelo proposto neste documento reflete o novo conjunto de premissas.
>
> **Convenção de rastreabilidade:** afirmações verificadas por leitura direta de código nesta
> sessão estão citações de arquivo; itens que dependem de estado de produção não validado ao
> vivo estão marcados como “conforme repositório”.

---

## 1. ESTADO INICIAL DO REPOSITÓRIO

Registrado **antes de qualquer inspeção**, na sessão atual (03/12/2026):

| Item | Valor |
|---|---|
| Diretório do projeto | `C:\Projetos\Tem_Aki_no_Bairro` |
| Repositório remoto (`origin`) | `git@github.com:Doriedson54/tem-aki-web-admin.git` |
| Branch atual | `restore_main` |
| HEAD | `1fdd22235d2f8d987f72976bbc1d87e1e8804acb` |
| Último commit | `1fdd222 fix: corrige resolução do papel administrativo no login` |

**`git status` (snapshot desta sessão)**
```
 M twa/gradle.properties
?? AUDITORIA_FASE_FINANCEIRA_1.md
?? releases/
```

**Arquivos modificados (preservados):**
- [twa/gradle.properties](file:///c:/Projetos/Tem_Aki_no_Bairro/twa/gradle.properties) — alteração local, **não commitada**.

**Arquivos não rastreados (preservados):**
- `releases/` — diretório com artefato assinado.
- [AUDITORIA_FASE_FINANCEIRA_1.md](file:///c:/Projetos/Tem_Aki_no_Bairro/AUDITORIA_FASE_FINANCEIRA_1.md) — relatório da fase anterior.

**Proibições respeitadas nesta fase (nenhuma foi executada):** `git reset`, `git clean`,
troca de branch, descarte de alterações, restauração de arquivos, migrations, SQL de escrita,
alterações no Supabase, alterações no código, commit, push, deploy. Toda a auditoria foi
**somente leitura**.

---

## 2. ARQUITETURA ATUAL RELEVANTE

### 2.1 Frontend
- **Stack:** React 19.2 + TypeScript 5.9 + Vite 7 (SPA), Tailwind CSS, React Router 7,
  axios, lucide-react ([package.json](file:///c:/Projetos/Tem_Aki_no_Bairro/package.json)).
- **Cascas de layout:**
  - `MainLayout` (site institucional + diretório).
  - `UserAppLayout` (PWA/mobile, rotas `/app/*`) — definido inline em
    [App.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/App.tsx#L464-L703).
  - `AdminLayout` (painel administrativo): [AdminLayout.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/layouts/AdminLayout.tsx).
- **Menu admin atual** ([AdminLayout.tsx#L14-L21](file:///c:/Projetos/Tem_Aki_no_Bairro/src/layouts/AdminLayout.tsx#L14-L21)):
  Dashboard, Estatísticas, Negócios, Categorias, Subcategorias, Avaliações — **não há item financeiro**.
- **Comunicação com backend:** instância axios única em [api.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/src/services/api.ts);
  token em `localStorage` injetado como `Authorization: Bearer`. O frontend **não usa `supabase-js`**:
  todo acesso a dados é mediado pela API.

### 2.2 Backend
- **Dispatcher único** em [api/[...path].ts](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts)
  (~3.900 linhas), roteado por [vercel.json](file:///c:/Projetos/Tem_Aki_no_Bairro/vercel.json) (`/api/:path*`).
- **Recursos do dispatcher:** `health`, `auth`, `categories`, `subcategories`, `businesses`
  (CRUD, `geocode/*`, `search`, `:id/lifecycle`), `dashboard/recent`, `statistics`,
  `report-shares` (+ `public/:token`), `favorites`, `leads`, `business-events`,
  `upload/image`, `reviews`, `business-images`.
- **Acesso ao banco:** exclusivamente `service_role` via `getSupabaseAdmin()`
  ([supabase.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/supabase.ts)).

### 2.3 Autenticação e autorização (do administrador)
- **Decisão de `admin` 100% server-side:** `resolveEffectiveRole()`
  ([auth.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/auth.ts)) só concede `admin`
  ao e-mail da allowlist (`ADMIN_EMAIL`, padrão `dsdodo18@hotmail.com`).
- Guardas: `requireAuth`, `requireAuthFromToken`, `requireRole`.
- Rotas administrativas usam `requireRole(user, ['admin'])` repetidamente no dispatcher.
- Rotas protegidas no frontend via `PrivateRoute` (`role="admin"` para `/admin`),
  conforme [App.tsx#L742-L752](file:///c:/Projetos/Tem_Aki_no_Bairro/src/App.tsx#L742-L752).

### 2.4 Padrão de LINK PRIVADO já existente (modelo direto para o módulo financeiro)
O projeto **já implementa** exatamente o padrão de “link individual secreto” pedido pela
especificação, para relatórios de desempenho:
- Tabela [business_report_shares](file:///c:/Projetos/Tem_Aki_no_Bairro/migration_statistics_02_business_report_shares.sql):
  guarda apenas `token_hash` (SHA-256), com `expires_at`, `revoked_at`, `created_by`, `business_id`.
- Geração do token: `randomBytes(32).toString('base64url')`
  ([statistics.ts#L439-L444](file:///c:/Projetos/Tem_Aki_no_Bairro/server/statistics.ts#L439-L444)).
- Endpoint **público** (sem autenticação) `GET /api/report-shares/public/:token`
  ([api/[...path].ts#L2972-L3069](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts#L2972-L3069)):
  busca por `token_hash`, retorna `404` se não existir, `410` se `revoked_at`/`expires_at` expirados.
- Endpoints administrativos `POST`/`DELETE`/`GET /api/report-shares` exigem `admin`.
- A rota é servida fora dos layouts: `relatorio-compartilhado/:token`
  ([App.tsx#L726](file:///c:/Projetos/Tem_Aki_no_Bairro/src/App.tsx#L726)), renderizada por
  [SharedReport.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/pages/SharedReport.tsx),
  página sem login que valida o token **apenas** no backend.

**Conclusão:** o módulo financeiro **não precisa inventar** mecânica de link privado — deve
**espelhar** o padrão consolidado de `business_report_shares`.

### 2.5 Visibilidade pública e suspensão
- `businesses.status ∈ {pending, active, inactive}` ([01_schema.sql#L57](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/01_schema.sql#L57)).
- **Listagem pública** `GET /api/businesses`: para não-admin força `status = 'active'`
  ([api/[...path].ts#L2328](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts#L2328)).
- **Detalhe público** `GET /api/businesses/:id`: para não-admin, se `status !== 'active'`
  retorna **404** ([api/[...path].ts#L2484](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts#L2484)).
- **Lifecycle** `PATCH /api/businesses/:id/lifecycle`
  ([api/[...path].ts#L2490-L2534](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts#L2490-L2534)):
  `suspend | deactivate | close | reactivate` → grava `status` (`active`/`inactive`),
  `lifecycle_state`, `lifecycle_updated_at`, `lifecycle_reason`.

**Conclusão:** a “suspensão da visibilidade pública por inadimplência” **já existe** como
mecanismo pronto (`suspend`/`reactivate` via lifecycle). O módulo financeiro pode acioná-lo
(hoje manualmente pelo admin) sem criar novo mecanismo de ocultação.

---

## 3. ESTRUTURAS EXISTENTES QUE PODEM SER REAPROVEITADAS

| Estrutura existente | Onde | Reaproveitamento no módulo financeiro |
|---|---|---|
| Dispatcher único | [api/[...path].ts](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts) | Adicionar recursos `billing`/`finance` no mesmo roteador (sem camada paralela). |
| Link privado com hash | `business_report_shares` + `/report-shares/public/:token` | **Modelo direto** do link do responsável financeiro. |
| Geração/validação de token | `generateShareToken` / `hashShareToken` ([statistics.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/statistics.ts#L439-L444)) | Reutilizar (ou extrair para `server/security.ts`). |
| Guardas de auth | `requireAuth` / `requireRole(['admin'])` ([auth.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/auth.ts)) | Proteger rotas financeiras do admin. |
| Lifecycle / visibilidade | `businesses/:id/lifecycle` | Suspensão/reativação por inadimplência. |
| Idempotência e erros | `isMissingColumnError`, `findMissingColumns`, `normalizeSupabaseError`, `ON CONFLICT` + `pg_advisory_xact_lock` | Padrão para migrations idempotentes e confirmações sem duplicidade. |
| Página pública sem login | [SharedReport.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/pages/SharedReport.tsx) | **Modelo da página do responsável financeiro** (mesma abordagem de token só no backend). |
| UI de relatório/impressão | `StatisticsUI` + `window.print()` | Base para exibição/impressão do relatório financeiro. |
| Estrutura do painel admin | [AdminLayout.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/layouts/AdminLayout.tsx) + `src/pages/admin/*` | Acrescentar item “Financeiro” e páginas admin. |
| Compartilhamento WhatsApp | `buildWhatsAppLink` ([businessLocation.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/src/lib/businessLocation.ts)) | Ação “enviar comprovante pelo WhatsApp”. |
| Timezone/periodo | `fortalezaDateKey`, `dayStartIso`, `resolveStatisticsPeriod` ([statistics.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/statistics.ts)) | Cálculo de vencimento (dia 15/20/21) em `America/Fortaleza` e filtros por período. |

---

## 4. TABELAS E RELACIONAMENTOS RELEVANTES

### 4.1 Existentes (conforme repositório)
- [01_schema.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/01_schema.sql):
  `profiles`, `categories`, `subcategories`, `businesses`, `leads`, `favorites`, `reviews`,
  `business_events`.
- [migration_statistics_02_business_report_shares.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/migration_statistics_02_business_report_shares.sql):
  `business_report_shares`.
- [migration_reviews_events.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/migration_reviews_events.sql),
  [03_business_events_retention.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/migrations/03_business_events_retention.sql):
  eventos diários/consolidação.
- `business_images` (referenciada no código).

### 4.2 Relacionamentos que importam para o financeiro
- `businesses.id` é a **referência fundamental da obrigação** (uma mensalidade por negócio).
- **NÃO existe** vínculo entre negócio e um usuário/servidor responsável:
  - `businesses` **não possui** `owner_id`/`user_id`/`profile_id`.
  - `profiles` (id, username, role, created_at) **não se liga** a negócios.
- **Isso deixa de ser bloqueador** nesta especificação: como o responsável **não tem conta**,
  a identificação dele se dá **pelo link privado vinculado ao `business_id`**, e não por um
  relacionamento usuário↔empresa. O vínculo `business_owners` proposto na auditoria anterior
  **não é necessário** enquanto a especificação atual vigorar.

### 4.3 Estado do banco (marcadores de atenção — conforme repositório)
- `businesses.status` aceita `pending/active/inactive` (sem `lifecycle_state` no schema base;
  as colunas de lifecycle pressupõem migration adicional — ver [04_lifecycle_closure.sql] referida
  em auditorias anteriores).
- Migração de `profiles.status`/lifecycle **não confirmada** em produção (divergência conhecida).
- Nenhuma tabela financeira existe: busca por `billing|invoice|pagamento|pix|financeiro` só
  encontra [legalDocuments.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/src/content/legalDocuments.ts)
  e comentários no schema.

---

## 5. ROTAS E COMPONENTES QUE RECEBERÃO INTEGRAÇÃO FUTURA

| Ponto de integração | Arquivo atual | O que muda (futuro, fora desta fase) |
|---|---|---|
| Rota pública do link financeiro | [App.tsx#L726](file:///c:/Projetos/Tem_Aki_no_Bairro/src/App.tsx#L726) (padrão de `relatorio-compartilhado/:token`) | Nova rota pública, ex.: `financeiro/:token`, fora dos layouts, sem login. |
| Botão **Financeiro** no cabeçalho | [BusinessDetails.tsx#L388-L468](file:///c:/Projetos/Tem_Aki_no_Bairro/src/pages/BusinessDetails.tsx#L388-L468) (site) e [AppBusinessDetails.tsx#L392-L418](file:///c:/Projetos/Tem_Aki_no_Bairro/src/pages/AppBusinessDetails.tsx#L392-L418) (PWA) | Botão no topo **entre “Voltar” e “Favoritos”**. Ver §5.1. |
| Menu do painel admin | [AdminLayout.tsx#L14-L21](file:///c:/Projetos/Tem_Aki_no_Bairro/src/layouts/AdminLayout.tsx#L14-L21) | Novo item “Financeiro”. |
| Páginas administrativas | [src/pages/admin](file:///c:/Projetos/Tem_Aki_no_Bairro/src/pages/admin) | Lista de mensalidades, confirmação, links, relatório. |
| Dispatcher de API | [api/[...path].ts](file:///c:/Projetos/Tem_Aki_no_Bairro/api/[...path].ts) | Recursos `billing/*` (admin) e `billing/public/:token`. |
| Documentos legais | [legalDocuments.ts#L123-L190](file:///c:/Projetos/Tem_Aki_no_Bairro/src/content/legalDocuments.ts#L123-L190) e [#L535-L548](file:///c:/Projetos/Tem_Aki_no_Bairro/src/content/legalDocuments.ts#L535-L548) | Ajuste de valor (R$ 25 → R$ 20) e status “planejado”. Ver §8. |

### 5.1 Posicionamento exato do botão “Financeiro”
- **Site** ([BusinessDetails.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/pages/BusinessDetails.tsx#L388-L394)):
  o cabeçalho é o overlay sobre o hero. Hoje: **“Voltar”** no topo esquerdo
  (`absolute top-space-4 left-space-4`); os botões de ação (**Salvar/Favoritos**, Compartilhar,
  WhatsApp) ficam na linha inferior direita ([#L434-L467](file:///c:/Projetos/Tem_Aki_no_Bairro/src/pages/BusinessDetails.tsx#L434-L467)).
  O botão **Financeiro** entraria ao lado (acima/à esquerda) de “Salvar”, formando a ordem
  visual **Voltar → Financeiro → Favoritos**.
- **PWA** ([AppBusinessDetails.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/pages/AppBusinessDetails.tsx#L392-L418)):
  o cabeçalho tem “Voltar” à esquerda e, à direita, dois botões redondos `h-11 w-11`:
  **Favoritar (Heart)** e **Compartilhar (Share2)**. O botão **Financeiro** entraria
  **entre “Voltar” e o botão Favoritar**.

> **Ponto de decisão (ver §8/§9):** sendo o financeiro de acesso **privado por link**, é
> preciso definir se o botão público fica **sempre visível** (levando a uma página que exige o
> link) ou **visível apenas** quando o dispositivo já possui a sessão do link. Como a
> especificação diz que o botão é do **perfil público**, a recomendação técnica é exibi-lo
> sempre, conduzindo à área privada (com validação server-side).

---

## 6. RECURSOS DISPONÍVEIS PARA RELATÓRIOS E QR CODE

### 6.1 Geração de PDF
- **Não há biblioteca de PDF** no projeto (nenhuma dependência `jspdf`/`pdfmake`/`pdf-lib`;
  busca negativa em [package.json](file:///c:/Projetos/Tem_Aki_no_Bairro/package.json)).
- O padrão de “PDF” hoje é **impressão do navegador**: botão “Imprimir / Salvar PDF” via
  `window.print()` em [SharedReport.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/pages/SharedReport.tsx),
  apoiado por classes `print:hidden` no [AdminLayout.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/layouts/AdminLayout.tsx#L26-L91).
- **Recomendação:** reutilizar a impressão do navegador (`window.print()` + CSS de impressão)
  para o PDF, evitando dependência pesada. Se for necessário PDF gerado no servidor, avaliar
  lib (ex.: `pdf-lib`) — decisão futura.

### 6.2 Planilhas / Excel
- **Não há biblioteca de planilhas** (`xlsx`/`exceljs`/`file-saver`: nenhuma encontrada).
- **Opção de menor custo:** exportar **CSV** gerado no frontend a partir dos dados já retornados
  pela API (compatível com Excel), sem dependência. Se for exigido `.xlsx` nativo, avaliar
  `exceljs`/`xlsx` (SheetJS) — decisão futura.

### 6.3 QR Code
- **Não há biblioteca de QR Code** (nenhuma dependência `qrcode`/`qrcode.react`).
- Para o Pix, o QR Code deriva do **BR Code (EMV)** — a string “Pix copia e cola”.
  Estratégias possíveis (a decidir na implementação):
  1. Gerar a string EMV no **backend** (a partir da chave Pix configurada) e renderizar o QR
     no frontend com uma lib leve de QR.
  2. Renderizar o QR **no servidor** (imagem) — sem dependência no cliente.
- Como o modelo é **manual**, o QR/“copia e cola” do Pix é **um facilitador de pagamento**;
  a confirmação continua sendo **manual** pelo administrador.

### 6.4 Gráficos/UI de relatório
- Componentes já existentes em [src/components/statistics/StatisticsUI.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/components/statistics/StatisticsUI.tsx)
  (`MetricCard`, `TrendChart`, `RatingDistributionChart`, `ComparisonIndicator`, formatadores)
  são reaproveitáveis para a apresentação do relatório financeiro (totais, pendências etc.).

---

## 7. RISCOS TÉCNICOS E DE SEGURANÇA

### 7.1 Segurança do link privado do responsável
A especificação exige que o acesso privado contemple: credencial aleatória segura,
armazenamento **somente do hash**, vínculo exclusivo a um negócio, troca da credencial inicial
por sessão protegida, cookies `HttpOnly`/`Secure`/`SameSite`, revogação de links/sessões,
proteção contra tentativas automatizadas, autorização **exclusivamente no servidor**, não
exposição de dados financeiros em APIs públicas, proteção contra CSRF e registro de eventos
sem armazenar segredos. **Avaliação técnica:**

| Requisito | Como atender (proposta, não implementada) |
|---|---|
| Credencial aleatória segura | `randomBytes(32).toString('base64url')` (padrão já usado). |
| Guardar só o hash | `token_hash` SHA-256 (padrão `business_report_shares`). |
| Vínculo a um negócio | `business_id` na linha do link; token resolve 1 negócio. |
| Troca por sessão | `POST /billing/public/:token/session` valida hash e emite **sessão opaca** (hash em DB). |
| Cookies | `HttpOnly; Secure; SameSite=Lax` (ou `Strict`), com expiração curta e renovável. |
| Revogação | `revoked_at` no link + tabela de sessões com revogação individual (deletar por sessão). |
| Anti-bruteforce | Rate limit por IP/token (não há rate limit hoje — **lacuna**, ver §8) + token longo (256 bits) torna adivinhação inviável. |
| Autorização no servidor | Toda leitura financeira resolve a sessão no backend; frontend nunca decide. |
| Não expor em APIs públicas | Rotas financeiras públicas **não** entram na listagem/páginas públicas; só via sessão do link. |
| CSRF | Com cookie de sessão, exigir **origem same-site** + header customizado e/ou double-submit token; `SameSite=Lax` reduz o vetor. |
| Registro sem segredos | Log de eventos financeiros grava IDs e metadados, **nunca** o token/segredo (padrão já adotado: sem PII em logs). |

> **Nota de arquitetura CSRF:** o admin usa `Authorization: Bearer` (localStorage), **imune a CSRF**
> por não usar cookie. O **responsável financeiro** usará cookie de sessão — portanto é o único
> fluxo que exige política de CSRF dedicada.

### 7.2 Riscos técnicos
1. **Sem trilha de auditoria genérica:** ações administrativas financeiras (confirmar pagamento,
   suspender, reativar) precisam de log dedicado com autor, data e motivo — **não existe** hoje.
2. **Schema de `businesses` incompleto em produção:** colunas de lifecycle podem não existir
   (migração 04 não confirmada). A suspensão depende dessas colunas.
3. **Divergência `active` × `pending`:** o schema aceita `pending`; a listagem pública só mostra
   `active`. Garantir que suspensão/reativação preserve a semântica correta.
4. **Sem rate limiting** de backend hoje → exposição a brute force no endpoint público do link.
5. **Sem integração Pix automática** — por decisão de escopo (manual). O risco é operacional
   (conferência humana), não técnico.
6. **Duplicidade de confirmação:** confirmar o mesmo pagamento duas vezes deve ser impedido por
   chave única/estado (`ÚNICO (business_id, competence)`), reaproveitando o padrão idempotente.
7. **Timezone:** vencimento/tolerância no fuso `America/Fortaleza` — usar os helpers existentes.

### 7.3 Riscos de escopo/negócio
- Confirmar que **não** haverá criação de contas/segmento de associados (a especificação proíbe
  sem justificativa e autorização expressa).
- Confirmar que o “botão Financeiro” público e o “link privado” não entram em conflito de UX.

---

## 8. LACUNAS QUE PRECISAM SER RESOLVIDAS

| # | Lacuna | Situação |
|---|---|---|
| 1 | Tabelas financeiras (mensalidade, pagamento, link) | **Não existem** — a criar. |
| 2 | Link privado do responsável | **Não existe** — a criar (espelhando `business_report_shares`). |
| 3 | Sessão baseada em cookie + CSRF | **Não existe** — a criar (único fluxo com cookie). |
| 4 | Rate limiting/anti-automação | **Não existe** — a criar/avaliar. |
| 5 | Trilha de auditoria financeira | **Não existe** — a criar. |
| 6 | Chave Pix configurável + QR/“copia e cola” | **Não existem** — a criar. |
| 7 | Painel financeiro admin (menu + páginas) | **Não existe** — a criar. |
| 8 | Relatório financeiro geral (filtros/totais/export) | **Não existe** — a criar. |
| 9 | Exportação PDF/Excel | **Sem bibliotecas** — decidir (impressão/CSV × lib dedicada). |
| 10 | Migração 04 (lifecycle de `businesses`/`profiles`) em produção | **Não confirmada**. |
| 11 | Divergência de valor nos Termos | Termos fixam **R$ 25,00**; especificação define **R$ 20,00**. |

**Divergência documental (item 11) — detalhe:**
[legalDocuments.ts#L123-L190](file:///c:/Projetos/Tem_Aki_no_Bairro/src/content/legalDocuments.ts#L123-L190)
já descreve: vencimento **dia 15**, tolerância **5 dias corridos**, suspensão **a partir do dia 21**
e **conferência manual** — **alinhado** à nova especificação (exceto o **valor**).
[legalDocuments.ts#L535-L548](file:///c:/Projetos/Tem_Aki_no_Bairro/src/content/legalDocuments.ts#L535-L548)
menciona “Mensalidades (planejado)” a partir de **janeiro de 2027**.
**Logo, a única correção textual essencial é: R$ 25,00 → R$ 20,00** (e remover “planejado”
quando a cobrança entrar em vigor).

**Decisões pendentes do responsável (não decidir sozinho):**
- Formato de exportação do relatório: **PDF por impressão + CSV** (sem lib) **ou** libs dedicadas.
- Se o botão público “Financeiro” deve ser sempre visível ou apenas com sessão do link.
- Política de geração de QR Pix: chave no backend (BR Code) — confirmar chave e titular.
- Periodicidade de geração das mensalidades (manual x automática) e tratamento de competências
  anteriores à implantação (sem retroatividade).

---

## 9. ARQUITETURA RECOMENDADA PARA O MÓDULO FINANCEIRO

> Princípio central: **`business_id` é a referência da obrigação**; a mensalidade de um negócio
> nunca quita a de outro; o histórico é imutável; a confirmação é **manual** pelo administrador;
> o responsável **não tem conta** — acessa por **link privado**.

### 9.1 Modelo de dados proposto (a criar em fase futura — NÃO criar agora)
1. **`billing_settings`** (configuração global) — `pix_key`, `pix_holder`, `instructions`,
   `amount_cents` padrão (2000), `due_day` (15), `tolerance_day` (20), `suspension_day` (21),
   `updated_at`. Linha única (ou tabela de parâmetros).
2. **`business_invoices`** (mensalidade por negócio e competência)
   - `id`, `business_id` → `businesses`, `competence` (`YYYY-MM`), `amount_cents`,
     `due_date`, `status` (`open|paid|overdue|exempt|canceled`), `created_at`, `updated_at`.
   - **ÚNICO (`business_id`, `competence`)** — impede cobrança duplicada.
3. **`business_payments`** (confirmações/tentativas — confirmação manual)
   - `id`, `invoice_id` → `business_invoices`, `amount_cents`, `paid_at` (informado),
     `confirmed_at` (data/hora da confirmação), `confirmed_by` (admin), `payer_name`,
     `pix_txid` (identificador da transação, quando houver), `method` (`pix`),
     `notes`, `created_at`.
   - Base para “valor efetivamente recebido”, “nome do pagador” e “ID da transação”.
4. **`business_payment_links`** (link privado do responsável) — **espelha `business_report_shares`**
   - `id`, `business_id` → `businesses`, `token_hash` (**único**), `label` (opcional),
     `created_by` (admin), `expires_at` (opcional), `revoked_at`, `last_access_at`, `created_at`.
   - **Somente hash** armazenado; token só é exibido uma vez ao admin.
5. **`business_payment_sessions`** (sessões do link — cookie)
   - `id`, `link_id` → `business_payment_links`, `session_hash` (**único**), `created_at`,
     `expires_at`, `revoked_at`, `last_seen_at`.
   - Permite **revogar sessões** individualmente sem trocar o link.
6. **`billing_audit_log`** (trilha de auditoria financeira)
   - `id`, `entity` (`invoice|payment|link|settings`), `entity_id`, `action`, `actor_id` (admin),
     `before` (jsonb), `after` (jsonb), `reason`, `created_at`.
   - Motivo: **não existe** trilha genérica hoje.

**Índices/restrições:** FKs com `on delete restrict` no que é histórico; índices em
`business_id`, `status`, `due_date`, `competence`, `invoice_id`; `CHECK` de valores ≥ 0.

**Relação com o existente:** `business_id` → `businesses`; `actor_id`/`confirmed_by` → `profiles`
(admin); padrão de link/sessão inspirado em `business_report_shares`.

### 9.2 Backend (novos recursos no dispatcher)
- **Público (sem login):**
  - `GET /api/billing/public/:token` — dados financeiros do negócio, **somente via sessão válida**.
  - `POST /api/billing/public/:token/session` — troca o token por **cookie de sessão**.
  - `GET /api/billing/public/summary` — resumo autenticado por cookie (mensalidades, pendências,
    Pix/chave/QR, instruções).
- **Admin (`requireRole(['admin'])`):**
  - `GET/POST/PATCH /api/billing/invoices` — criar/gerenciar mensalidades.
  - `POST /api/billing/invoices/:id/confirm` — **confirmação manual** (pagador, txid, valor, data).
  - `POST /api/billing/invoices/:id/waive|cancel` — isenção/cancelamento (com auditoria).
  - `GET/POST/DELETE /api/billing/links` — gerenciar links individuais (retorna token 1x; revoga).
  - `GET /api/billing/report` — **relatório geral** (filtros/totais; ver §11).
  - `GET/PUT /api/billing/settings` — chave Pix e parâmetros.

### 9.3 Frontend
- **Área do responsável (página pública do link)** — espelha [SharedReport.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/pages/SharedReport.tsx):
  sem login, token só no backend, cookie de sessão. Exibe: mensalidades pagas/a vencer/pendentes
  e vencidas, histórico, chave Pix + QR/“copia e cola”, instruções e botão “Enviar comprovante
  no WhatsApp” (`buildWhatsAppLink`). **Somente leitura** — sem ações de escrita.
- **Botão “Financeiro”** no cabeçalho do perfil público (site e PWA), **entre “Voltar” e “Favoritos”** (§5.1).
- **Painel admin:** novo item “Financeiro” no [AdminLayout.tsx](file:///c:/Projetos/Tem_Aki_no_Bairro/src/layouts/AdminLayout.tsx)
  → páginas: Mensalidades, Confirmações, Links individuais, Configurações (Pix), **Relatório geral**.

### 9.4 Automação de vencimento/inadimplência
- Job/cron (ou ação manual do admin) que, na virada do dia: marca `overdue` após o dia 15 sem
  pagamento, tolera até o dia 20, e a partir do dia 21 aciona `lifecycle=suspend`.
- Reativação automática ao confirmar pagamento. Datas calculadas em `America/Fortaleza`.
- **Sem exclusão de dados** em nenhuma hipótese.

---

## 10. PROPOSTA DE ORGANIZAÇÃO DAS PRÓXIMAS FASES

| Fase | Objetivo | Dependências | Riscos |
|---|---|---|---|
| **F1** | Aprovação deste relatório e das decisões pendentes (§8) | Responsável | Bloqueia o restante |
| **F2** | Modelo de dados (migration **idempotente**) — §9.1 | F1 | Integridade/índices; conferir migração 04 |
| **F3** | API financeira admin (mensalidades, confirmação manual, auditoria) | F2 | Duplicidade → usar `ÚNICO (business_id, competence)` |
| **F4** | Link privado + sessão cookie + CSRF + rate limit | F2 | Segurança do link (brute force/CSRF) |
| **F5** | Área do responsável (página do link) | F4 | UX para público não técnico; somente leitura |
| **F6** | Botão “Financeiro” no perfil (site + PWA) | F5 | Posicionamento/visibilidade (§5.1) |
| **F7** | Painel financeiro admin (menu + páginas) | F3 | Não duplicar estrutura admin |
| **F8** | Relatório geral financeiro (§11) + exportação | F3/F7 | Definir formato (impressão/CSV × lib) |
| **F9** | Vencimento/inadimplência + suspensão/reativação | F3 + F7 | Não afetar visibilidade indevidamente |
| **F10** | Atualização dos Termos (R$ 25 → R$ 20) e “planejado” | F1 | Divergência documental |
| **F11** | Testes de ponta a ponta + hardening | F4–F10 | Só ir a produção após validação |

Riscos transversais: (a) migração 04 não aplicada em produção; (b) ausência de rate limit;
(c) sem trilha de auditoria hoje; (d) divergência de valor nos Termos.

---

## 11. PROPOSTA DE INTEGRAÇÃO DO RELATÓRIO FINANCEIRO GERAL

### 11.1 Campos exigidos × origem
| Campo | Origem proposta |
|---|---|
| Nome do negócio | `businesses.name` |
| Competência da mensalidade | `business_invoices.competence` |
| Situação financeira | `business_invoices.status` (+ cálculo de atraso) |
| Valor devido | `business_invoices.amount_cents` |
| Valor efetivamente recebido | `business_payments.amount_cents` (soma confirmada) |
| Data/hora da confirmação | `business_payments.confirmed_at` |
| Nome do pagador (quando identificável) | `business_payments.payer_name` |
| Identificador da transação Pix | `business_payments.pix_txid` |
| Administrador responsável | `business_payments.confirmed_by` → `profiles` |

### 11.2 Filtros e totais (futuro)
- Filtro por **mês/período** (reutilizar helpers de período de [statistics.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/server/statistics.ts)).
- Filtro por **negócio** e por **situação**.
- **Total arrecadado**, **nº de pagantes**, **nº de pendências**, **nº de inadimplentes**, **total a receber**.
- **Exportação:** PDF via `window.print()` (padrão existente) e **CSV** para Excel (sem dependência);
  `.xlsx` nativo só se aprovado (§6.2).

### 11.3 Endpoint e página
- Backend `GET /api/billing/report` (admin) com parâmetros de período/situação/negócio.
- Frontend: página no painel admin reutilizando componentes de
  [StatisticsUI](file:///c:/Projetos/Tem_Aki_no_Bairro/src/components/statistics/StatisticsUI.tsx)
  (`MetricCard` para totais) + tabela + botões de exportação.
- **Não criar o relatório nesta fase** — apenas a arquitetura.

---

## 12. RELAÇÃO EXPLÍCITA DE TUDO QUE **NÃO** FOI ALTERADO

**Git (antes e depois idênticos)**
- Branch `restore_main` — **inalterada**.
- HEAD `1fdd22235d2f8d987f72976bbc1d87e1e8804acb` — **inalterado**.
- `twa/gradle.properties` — **preservado** (continua modificado localmente).
- `releases/` — **preservado** (continua não rastreado).
- [AUDITORIA_FASE_FINANCEIRA_1.md](file:///c:/Projetos/Tem_Aki_no_Bairro/AUDITORIA_FASE_FINANCEIRA_1.md) — **preservado** (não rastreado).

**Código-fonte:** nenhum arquivo `.ts/.tsx/.sql/.json/.css/.md` existente foi alterado.
**Banco de dados / Supabase:** nenhuma migration, nenhum SQL (leitura ou escrita), nenhuma
alteração de schema, RLS, dados ou configuração.
**Operações proibidas não executadas:** `git reset`, `git clean`, troca de branch, descarte de
alterações, restauração de arquivos, commit, push, deploy.

**Único artefato novo:** este relatório
([AUDITORIA_MODULO_FINANCEIRO_FASE_1.md](file:///c:/Projetos/Tem_Aki_no_Bairro/AUDITORIA_MODULO_FINANCEIRO_FASE_1.md)),
arquivo de documentação, **não rastreado** pelo Git.

---

## ENCERRAMENTO

1. Relatório completo apresentado.
2. **Nenhum arquivo existente foi alterado.** O único artefato novo é este relatório.
3. **Nenhum comando de escrita foi executado no banco.** A auditoria foi estritamente READ-ONLY.
4. **Não houve commit, push nem deploy.**
5. **Estado do Git:** inalterado em relação ao início (branch `restore_main`, HEAD `1fdd222`,
   `twa/gradle.properties` modificado e `releases/` não rastreado preservados), acrescido apenas
   deste relatório como arquivo não rastreado.
6. **Aguardando autorização expressa** para a próxima fase.

**Não iniciar implementação, criação de tabelas ou alterações no banco.**
A próxima fase depende da análise e aprovação deste relatório pelo administrador do projeto.

---

*Documento gerado em auditoria somente-leitura. Nenhuma configuração da chave Pix foi criada,
nenhum link foi gerado e nenhuma cobrança foi realizada.*
