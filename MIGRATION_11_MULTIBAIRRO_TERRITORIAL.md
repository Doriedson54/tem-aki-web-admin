# MIGRATION 11 — Estrutura territorial multibairro

**PACOTE 1 — Banco de dados e governança territorial**
Repositório: `C:\Projetos\Tem_Aki_no_Bairro` · Migração: `supabase/migrations/11_multibairro_territorial.sql`

> Documento objetivo da estrutura criada e das decisões adotadas. **Nada foi executado**:
> nenhum SQL foi aplicado no Supabase, nenhuma migration foi executada e nenhum dado de
> produção foi alterado. Entrega exclusivamente local, para revisão e aplicação manual autorizada.

---

## 1. Objetivo

Preparar o banco para associar **um mesmo estabelecimento a um ou mais bairros**, sem
duplicar o registro do negócio. Hoje `neighborhood`/`city`/`state` em `public.businesses`
são apenas texto livre, sem domínio nem integridade — não há modelo territorial relacional.

## 2. Arquivos entregues

| Arquivo | Papel |
|---|---|
| [11_multibairro_territorial.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/migrations/11_multibairro_territorial.sql) | Migration de implantação (aditiva, idempotente). |
| [11_multibairro_territorial_rollback.sql](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/migrations/11_multibairro_territorial_rollback.sql) | Rollback (DROP aditivo das 3 tabelas). |
| [11_multibairro_territorial.sql (testes)](file:///c:/Projetos/Tem_Aki_no_Bairro/supabase/tests/11_multibairro_territorial.sql) | Testes SQL das regras e integridade territorial (transação revertida). |
| [multibairro.migration.test.ts](file:///c:/Projetos/Tem_Aki_no_Bairro/tests/multibairro.migration.test.ts) | Testes Node (`npm test`) de integridade estática da migration/rollback. |
| `MIGRATION_11_MULTIBAIRRO_TERRITORIAL.md` | Este documento. |

## 3. Estrutura criada

```
municipalities 1──N neighborhoods N──N businesses
                          (business_neighborhoods, is_primary)
```

### 3.1 `public.municipalities`
`id` (PK, `gen_random_uuid()`), `name`, `state` (UF), `slug`, `status` (`active|inactive`),
`center_lat`, `center_lng`, `created_at`, `updated_at`.
Restrições: `unique (state, slug)`, checagens de `status`, `name`/`slug` não vazios e UF
com 2 letras maiúsculas. Índice em `status`. Trigger `updated_at` (reusa `public.set_updated_at()`).

### 3.2 `public.neighborhoods`
`id` (PK), `municipality_id` (FK → `municipalities`), `name`, `slug`, `status`,
`center_lat`, `center_lng`, `boundary` (GeoJSON opcional, `jsonb`), `created_at`, `updated_at`.
Restrições: `unique (municipality_id, name)`, `unique (municipality_id, slug)`, checagens de
`status`/`name`/`slug`, `boundary` nulo ou objeto JSON. Índices em `municipality_id` e `status`.
Trigger `updated_at`.

### 3.3 `public.business_neighborhoods`
`business_id` (FK → `businesses`), `neighborhood_id` (FK → `neighborhoods`), `is_primary`,
`created_at`. **PK composta (`business_id`, `neighborhood_id`).** Índice
`business_neighborhoods_neighborhood_id_idx`. Índice único parcial
`business_neighborhoods_primary_uq ON (business_id) WHERE is_primary`.

## 4. Regras garantidas e decisões

| Regra | Como é garantida |
|---|---|
| Um negócio atende vários bairros | N:N em `business_neighborhoods` (PK composta) |
| No máximo **um bairro principal** por negócio | Índice único parcial `(business_id) WHERE is_primary` |
| Um município contém vários bairros | `neighborhoods.municipality_id` (1:N) |
| Um bairro pertence a exatamente um município | FK `NOT NULL` em `municipality_id` |
| Consistência município↔bairro↔negócio | A associação aponta sempre para um `neighborhood` existente (o município é implícito) — sem combinações ambíguas |
| Endereço físico separado dos bairros | Nenhuma coluna de `businesses` é alterada; endereço continua em `address`/`city`/`state`/`zip_code` |
| Nova Terra = bairro padrão temporário | Seed idempotente (`Residencial Nova Terra`, `active`) |
| Nova Era = primeiro novo território | **Não semeado**: modelo comentado, exige dados geográficos confirmados |
| Associações antigas só com evidência | Migration **não** faz backfill; casos ambíguos permanecem sem associação |

**Decisões estruturais:**
- `neighborhoods.municipality_id` → **ON DELETE RESTRICT**: município com bairros não é
  apagado; a desativação é **lógica** (`status = 'inactive'`) e transacional.
- `business_neighborhoods.business_id` → **ON DELETE CASCADE**: excluir negócio remove
  apenas suas associações, sem afetar dados financeiros/históricos.
- `business_neighborhoods.neighborhood_id` → **ON DELETE RESTRICT**: preserva o histórico territorial.
- Mensalidade continua **uma por negócio** (`business_invoices.business_id`) — associar
  bairros **não** gera cobrança. Regras financeiras e categorias **inalteradas**.

## 5. Segurança

- RLS **habilitada** nas 3 tabelas, **sem policies** (nem públicas nem restritas).
- `revoke all` de `public, anon, authenticated`; `grant select, insert, update, delete`
  **apenas** para `service_role`.
- O frontend **não** acessa estas tabelas: o acesso é mediado pelo backend
  (`api/[...path].ts` via `getSupabaseAdmin()` / `service_role`).
- Nenhuma permissão de `anon`/`authenticated` é ampliada; nenhum papel é alterado.

## 6. Testes

### 6.1 `npm test` — `tests/multibairro.migration.test.ts`
Validação estática (sem banco): existência das 3 tabelas, índice único parcial de bairro
principal, FKs (CASCADE/RESTRICT), RLS habilitada sem policies, privilégios exclusivos da
`service_role`, ausência de `grant` para `anon`/`authenticated`, ausência de alteração em
`businesses`/financeiro, Nova Era comentado, Nova Terra ativo e coerência do rollback.

### 6.2 Teste SQL — `supabase/tests/11_multibairro_territorial.sql`
Executar no SQL Editor **após** aplicar a migration (transação revertida no final — não
persiste nada). Cobre: (A) estrutura/RLS/policies/privilégios; (B) negócio em vários bairros;
(C) bloqueio de segundo bairro principal; (D) município com vários bairros + RESTRICT;
(E) CASCADE no negócio + RESTRICT no bairro; (F) consistência (associação exige bairro existente).

## 7. Procedimento de aplicação (futuro — manual e autorizado)

1. **Backup lógico validado** de `public` (tamanho, SHA-256, `pg_restore --list`).
2. Revisar o SQL da migration 11 (aditivo; sem DML de negócio).
3. Aplicar `11_multibairro_territorial.sql` em **uma transação** (`begin; … commit;`).
4. Rodar `supabase/tests/11_multibairro_territorial.sql` (esperado: mensagens `A OK`…`OK testes territoriais concluídos`).
5. Configurar no backend (Pacote 2) o acesso territorial via `service_role`.

**Reversão:** `11_multibairro_territorial_rollback.sql` (DROP das 3 tabelas em ordem inversa).
Destrutivo se já houver dados territoriais — exige autorização expressa e backup.

## 8. Riscos e pendências

- **Coordenadas de Nova Era** não confirmadas → não semeadas (modelo comentado). Não inventar dados.
- **Coordenadas/limite do município** e do bairro Nova Terra: usados valores já documentados
  no app (`NOVA_TERRA_CENTER_LAT/LNG`); `boundary` fica nulo até haver GeoJSON confirmado.
- **Backfill de associações antigas** fora do Pacote 1 (pacote posterior, por evidência; ambíguos sem associação).
- **`businesses.neighborhood` textual** permanece intacto durante a transição (compatibilidade).
- Nada de Pacote 2/3/4 (backend, admin, app, migração de dados) foi implementado aqui.

---
**Escopo desta execução:** apenas arquivos locais do Pacote 1. Sem SQL executado, sem migration
aplicada, sem alteração de produção, sem commit/push/deploy.
