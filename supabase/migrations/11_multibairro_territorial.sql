-- ============================================================================
-- M11 — Estrutura territorial multibairro
-- ----------------------------------------------------------------------------
-- Finalidade:
--   Preparar o banco para associar UM MESMO estabelecimento a UM OU MAIS
--   bairros, SEM duplicar o registro do negocio. Cria o modelo territorial
--   relacional que hoje nao existe (bairro/cidade sao apenas texto livre em
--   public.businesses).
--
-- Objetos criados:
--   1. public.municipalities         — municipios.
--   2. public.neighborhoods          — bairros, vinculados a um municipio.
--   3. public.business_neighborhoods — associacao N:N negocio <-> bairro.
--
-- Regras estruturais garantidas por este esquema:
--   * Um negocio pode atender VARIOS bairros (N:N em business_neighborhoods).
--   * Cada negocio tem, NO MAXIMO, um bairro principal
--     (indice unico parcial business_neighborhoods_primary_uq).
--   * Um municipio contem varios bairros (neighborhoods.municipality_id, 1:N).
--   * Um bairro pertence a EXATAMENTE um municipio (FK NOT NULL).
--   * Consistencia municipio<->bairro<->negocio: a associacao referencia sempre
--     um bairro existente (que ja carrega o municipio), evitando combinacoes
--     ambiguas de municipio/bairro no mesmo vinculo.
--   * O ENDERECO FISICO do negocio (colunas textuais em public.businesses:
--     address/neighborhood/city/state/zip_code/latitude/longitude) permanece
--     SEPARADO dos bairros ATENDIDOS. Nenhuma coluna de businesses e alterada.
--
-- Preservacao de dados e funcionalidades (NAO altera nada existente):
--   * Nenhum UPDATE/DELETE em businesses, mensalidades, avaliacoes, favoritos,
--     eventos ou estatisticas.
--   * Nenhuma duplicacao de negocio: a identidade (businesses.id) permanece.
--   * Nenhuma regra financeira nem categoria/subcategoria e alterada.
--   * Esta migration NAO migra associacoes antigas automaticamente. O backfill
--     (por evidencia confiavel) e os casos ambiguos (mantidos SEM associacao)
--     ficam para pacote posterior — conforme decisao do proprietario.
--
-- Seed territorial minimo (idempotente):
--   * Municipio: Sao Jose de Ribamar / MA.
--   * Bairro padrao temporario: Residencial Nova Terra (ativo), com o centroide
--     ja documentado no aplicativo.
--   * Residencial Nova Era NAO e inserido automaticamente: e o proximo
--     territorio, mas SO deve ser cadastrado quando houver DADOS GEOGRAFICOS
--     CONFIRMADOS (nome oficial, centroide e/ou limite). Ha um modelo comentado.
--
-- Seguranca:
--   * RLS HABILITADA nas 3 tabelas, SEM policies publicas.
--   * Acesso exclusivo da service_role (backend). REVOKE de public/anon/
--     authenticated; GRANT apenas para service_role.
--   * O frontend NAO acessa estas tabelas diretamente (arquitetura mediada pelo
--     dispatcher api/[...path].ts via getSupabaseAdmin()).
--   * Nenhuma permissao de anon/authenticated e ampliada.
--
-- Idempotencia:
--   * create table/index if not exists, drop ... if exists, ON CONFLICT DO NOTHING.
--   * Reaplicar a migration e no-op.
--
-- Pre-requisitos: schema base (01_schema.sql) aplicado — public.businesses e
--   public.set_updated_at() existem.
--
-- Reversao: 11_multibairro_territorial_rollback.sql (drop aditivo das 3 tabelas).
--
-- IMPORTANTE: esta migration e entregue APENAS como arquivo local para revisao e
-- aplicacao manual autorizada. Nenhum acesso ao Supabase de producao e feito.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. public.municipalities — municipios
-- ----------------------------------------------------------------------------
create table if not exists public.municipalities (
  id uuid not null default gen_random_uuid(),
  name text not null,
  state text not null,
  slug text not null,
  status text not null default 'active',
  center_lat double precision,
  center_lng double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint municipalities_pkey primary key (id),
  constraint municipalities_state_slug_uq unique (state, slug),
  constraint municipalities_status_check check (status in ('active', 'inactive')),
  constraint municipalities_name_check check (btrim(name) <> ''),
  constraint municipalities_slug_check check (btrim(slug) <> ''),
  constraint municipalities_state_check check (state ~ '^[A-Z]{2}$')
);

comment on table public.municipalities is
  'Municipios do territorio. Contem varios bairros. Acesso apenas backend/service_role (RLS sem policies).';

create index if not exists municipalities_status_idx
  on public.municipalities (status);

alter table public.municipalities enable row level security;
-- Sem policies: apenas a service_role (backend) acessa.

-- ----------------------------------------------------------------------------
-- 2. public.neighborhoods — bairros vinculados a um municipio
-- ----------------------------------------------------------------------------
create table if not exists public.neighborhoods (
  id uuid not null default gen_random_uuid(),
  municipality_id uuid not null,
  name text not null,
  slug text not null,
  status text not null default 'active',
  center_lat double precision,
  center_lng double precision,
  boundary jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint neighborhoods_pkey primary key (id),
  constraint neighborhoods_municipality_name_uq unique (municipality_id, name),
  constraint neighborhoods_municipality_slug_uq unique (municipality_id, slug),
  constraint neighborhoods_status_check check (status in ('active', 'inactive')),
  constraint neighborhoods_name_check check (btrim(name) <> ''),
  constraint neighborhoods_slug_check check (btrim(slug) <> ''),
  constraint neighborhoods_boundary_check
    check (boundary is null or jsonb_typeof(boundary) = 'object'),
  -- ON DELETE RESTRICT: nao se apaga municipio com bairros. A desativacao de um
  -- municipio e LOGICA e transacional, tratando seus bairros de forma coerente.
  constraint neighborhoods_municipality_fkey
    foreign key (municipality_id) references public.municipalities (id) on delete restrict
);

comment on table public.neighborhoods is
  'Bairros/residenciais vinculados a um municipio. ON DELETE RESTRICT preserva a integridade: municipio com bairros so e desativado (status=inactive). Acesso apenas service_role.';

create index if not exists neighborhoods_municipality_id_idx
  on public.neighborhoods (municipality_id);
create index if not exists neighborhoods_status_idx
  on public.neighborhoods (status);

alter table public.neighborhoods enable row level security;
-- Sem policies: apenas a service_role (backend) acessa.

-- ----------------------------------------------------------------------------
-- 3. public.business_neighborhoods — associacao N:N negocio <-> bairro
-- ----------------------------------------------------------------------------
create table if not exists public.business_neighborhoods (
  business_id uuid not null,
  neighborhood_id uuid not null,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  constraint business_neighborhoods_pkey primary key (business_id, neighborhood_id),
  -- ON DELETE CASCADE: excluir o negocio remove apenas suas associacoes. Nao
  -- afeta dados financeiros, avaliacoes, favoritos nem historico.
  constraint business_neighborhoods_business_fkey
    foreign key (business_id) references public.businesses (id) on delete cascade,
  -- ON DELETE RESTRICT: preserva o historico territorial (bairro com associacao
  -- nao pode ser excluido).
  constraint business_neighborhoods_neighborhood_fkey
    foreign key (neighborhood_id) references public.neighborhoods (id) on delete restrict
);

comment on table public.business_neighborhoods is
  'Associacao N:N entre negocios e bairros atendidos. Um negocio atende varios bairros e tem no maximo um principal (indice unico parcial). Acesso apenas service_role.';

-- Um negocio atende varios bairros; NO MAXIMO UM bairro principal por negocio.
create unique index if not exists business_neighborhoods_primary_uq
  on public.business_neighborhoods (business_id)
  where is_primary;

-- Listagens territoriais por bairro (o indice da PK ja cobre buscas por business_id).
create index if not exists business_neighborhoods_neighborhood_id_idx
  on public.business_neighborhoods (neighborhood_id);

alter table public.business_neighborhoods enable row level security;
-- Sem policies: apenas a service_role (backend) acessa.

-- ----------------------------------------------------------------------------
-- 4. Trigger de updated_at (reutiliza public.set_updated_at da base)
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'trg_municipalities_updated_at') then
    create trigger trg_municipalities_updated_at
      before update on public.municipalities
      for each row execute function public.set_updated_at();
  end if;

  if not exists (select 1 from pg_trigger where tgname = 'trg_neighborhoods_updated_at') then
    create trigger trg_neighborhoods_updated_at
      before update on public.neighborhoods
      for each row execute function public.set_updated_at();
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 5. Seed territorial minimo (idempotente)
-- ----------------------------------------------------------------------------
-- Municipio: Sao Jose de Ribamar / MA.
insert into public.municipalities (name, state, slug, status)
values ('São José de Ribamar', 'MA', 'sao-jose-de-ribamar', 'active')
on conflict (state, slug) do nothing;

-- Bairro padrao temporario: Residencial Nova Terra.
-- Centroide conforme constante documentada no aplicativo
-- (NOVA_TERRA_CENTER_LAT/LNG em api/[...path].ts e src/config/geo.ts).
insert into public.neighborhoods (municipality_id, name, slug, status, center_lat, center_lng)
select m.id, 'Residencial Nova Terra', 'residencial-nova-terra', 'active', -2.5712107, -44.1521924
  from public.municipalities m
 where m.state = 'MA' and m.slug = 'sao-jose-de-ribamar'
on conflict (municipality_id, slug) do nothing;

-- ----------------------------------------------------------------------------
-- Residencial Nova Era — PROXIMO territorio.
-- NAO inserir sem DADOS GEOGRAFICOS CONFIRMADOS (nome oficial, centroide/limite).
-- Modelo — descomentar SOMENTE apos a confirmacao dos dados:
--
-- insert into public.neighborhoods (municipality_id, name, slug, status, center_lat, center_lng, boundary)
-- select m.id, 'Residencial Nova Era', 'residencial-nova-era', 'inactive', <center_lat>, <center_lng>, <geojson|null>
--   from public.municipalities m
--  where m.state = 'MA' and m.slug = 'sao-jose-de-ribamar'
-- on conflict (municipality_id, slug) do nothing;
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- 6. Privilegios — acesso exclusivo da service_role (backend)
-- ----------------------------------------------------------------------------
-- Revoga privilegios diretos/de HERANCA de public, anon e authenticated.
-- NAO amplia permissoes de anon/authenticated. Frontend nao acessa direto.
revoke all on
  public.municipalities,
  public.neighborhoods,
  public.business_neighborhoods
  from public, anon, authenticated;

grant select, insert, update, delete on
  public.municipalities,
  public.neighborhoods,
  public.business_neighborhoods
  to service_role;

commit;

-- ============================================================================
-- FIM DA MIGRATION 11
-- ============================================================================
