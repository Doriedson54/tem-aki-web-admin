## Tem Aki no Bairro – Produção (Supabase + Vercel)
### 1) Supabase (Banco + Auth)
Crie um projeto no Supabase e execute no **SQL Editor** nesta ordem:
1. `supabase/01_schema.sql`
2. `supabase/02_storage.sql`
3. `supabase/03_admin_user.sql` (depois de criar o usuário no Auth)

### 2) Usuário admin
- Crie um usuário via Supabase Auth (email/senha).
- Depois, marque ele como admin:
```sql
insert into public.profiles (id, role)
values ('<USER_ID_DO_AUTH>', 'admin')
on conflict (id) do update set role = excluded.role;
```

### 3) Vercel (tem-aki-front-adm) - passo a passo didático
1. Crie/abra o projeto no Vercel e confirme:
- Root Directory: `tem-aki-front-adm`
- Build Command: `npm run build` (não use textos do tipo “or vite command”)
- Output Directory: `dist`
2. Em **Settings > Environment Variables**, crie:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_STORAGE_BUCKET=business-images`
- `CRON_SECRET` (ver seção 6 — execução automática da inadimplência)
3. Aplique as variáveis em:
- Production
- Preview
4. Domínios:
- `temakinobairro.com.br` como **Primary**
- `www.temakinobairro.com.br` como **Redirect to Primary**
5. DNS (Registro.br):
- Nameservers do domínio apontando para Vercel (já em uso no seu caso)
- Aguarde propagação e em Vercel clique em **Refresh** até ficar **Valid Configuration**
6. Deploy:
- Garanta que o deploy está usando o último commit da `main`
- Se necessário, clique em **Redeploy**

Storage (upload de imagens):
- Crie um bucket público chamado `business-images` no Supabase Storage

### 4) Rotas de API no mesmo domínio
Este projeto expõe rotas serverless em `/api/*` (Vercel Functions) para:
- `/api/health`
- `/api/auth/login`
- `/api/auth/verify`
- `/api/auth/refresh`
- `/api/auth/profile`
- `/api/categories`
- `/api/businesses`
- `/api/favorites`

### 5) Smoke test pós-deploy
1. Infra:
- `GET https://temakinobairro.com.br/api/health` deve retornar `success: true`
2. Auth:
- Login deve retornar `token` e dados de usuário
3. CRUD:
- Listar categorias/negócios
- Criar/editar negócio (admin)
- Upload de imagem para o bucket
4. Cliente:
- `www.temakinobairro.com.br` deve redirecionar para `https://temakinobairro.com.br`

### 6) Execução automática da inadimplência (Vercel Cron)

A rotina diária de suspensão/reativação por inadimplência é executada pelo
endpoint `GET /api/billing/delinquency/run`, agendado em `vercel.json` (bloco
`crons`, atualmente `0 9 * * *` — todos os dias às 09:00 UTC, 06:00 em
`America/Fortaleza`).

Configuração externa necessária (variáveis de ambiente do servidor Vercel):

- `CRON_SECRET` — **obrigatória para autenticar** a chamada do Vercel Cron.
  - Finalidade: quando definida, a Vercel envia automaticamente
    `Authorization: Bearer <CRON_SECRET>` na requisição do cron; o endpoint
    valida esse segredo em tempo constante e rejeita (**401**) qualquer chamada
    sem segredo válido.
  - Alternativamente, o endpoint aceita o header dedicado
    `x-billing-cron-secret: <CRON_SECRET>` (útil para disparo manual controlado
    por um operador autorizado).
  - Ambientes: **Production** e **Preview**. **Não inserir o valor no
    repositório.**

- `BILLING_DELINQUENCY_CRON_ENABLED` — **chave de ativação da automação**.
  - Finalidade: autorizar (ou não) a execução automática das suspensões/reativações.
  - Comportamento:
    - **Ausente** → automação **desabilitada**.
    - **`false`** → automação **desabilitada**.
    - **`true`** → automação autorizada, **desde que** o `CRON_SECRET` também
      seja válido.
    - Qualquer outro valor → **desabilitado** (somente o literal `true` habilita).
  - Ambientes: **Production** (e **Preview** se for testar lá).
  - **No primeiro deploy manter `false` ou ausente.** A ativação é uma etapa
    operacional posterior, mediante autorização expressa. A variável **nunca**
    é lida pelo frontend nem pode ser alterada pela interface.

Procedimento de ativação/desativação:
1. Definir `BILLING_DELINQUENCY_CRON_ENABLED=true` em **Settings > Environment
   Variables** na Vercel e reimplantar (ou editar e aplicar).
2. Para **desativar**, remover a variável ou defini-la como `false` e reimplantar.
3. Sempre confirmar que `CRON_SECRET` está configurado antes de habilitar.

Horário do Cron:
- Agendamento `0 9 * * *` em `vercel.json` (bloco `crons`).
- A Vercel opera em **UTC**: 09:00 UTC = **06:00 em `America/Fortaleza`**.

Como verificar se a automação está habilitada:
- `GET /api/billing/delinquency/status` (admin) exibe a última execução.
- Chamar `GET /api/billing/delinquency/run` com o segredo: se a automação estiver
  desligada, retorna **503** (`Execução automática desabilitada.`) sem processar.

Como interpretar os erros da rota de cron:
- **401** `Não autorizado.` — `CRON_SECRET` ausente/inválido na chamada.
- **503** `Execução automática desabilitada.` — segredo válido, mas
  `BILLING_DELINQUENCY_CRON_ENABLED` ausente/`false`.

Observações:
- O endpoint de cron é independente da autenticação administrativa comum e não
  aceita execução pública.
- A execução é idempotente: empresas já suspensas não são suspensas novamente e
  atualizações usam guarda condicional (uma instrução atômica por empresa).
- A execução **manual** administrativa (prévia e execução) continua disponível no
  painel mesmo com a automação desabilitada.
