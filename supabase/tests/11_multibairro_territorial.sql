-- ============================================================================
-- M11 — Testes da estrutura territorial multibairro
-- ----------------------------------------------------------------------------
-- Executa SOMENTE dentro de uma transacao revertida (ROLLBACK no final).
-- Nao persiste dados e nao altera a producao.
--
-- Pre-requisito: 11_multibairro_territorial.sql aplicada.
-- Uso: cole no SQL Editor do Supabase e execute. O resultado final deve ser a
-- mensagem "OK ...". Se houver erro, nada foi persistido (rollback).
--
-- Cobre:
--   A) estrutura: 3 tabelas existem, RLS habilitada, SEM policies publicas,
--      privilegios exclusivos da service_role (anon/authenticated sem acesso);
--   B) um negocio em VARIOS bairros (N:N);
--   C) no MAXIMO um bairro principal por negocio;
--   D) municipio contem varios bairros + integridade referencial (RESTRICT);
--   E) CASCADE das associacoes ao excluir o negocio (nao afeta mais nada) e
--      RESTRICT para excluir bairro com associacao;
--   F) consistencia: associacao exige bairro existente (municipio implicito).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- A) Estrutura, RLS, policies e privilegios
-- ----------------------------------------------------------------------------
do $m11a$
declare
  v_tbl  text;
  v_tbls text[] := array['municipalities', 'neighborhoods', 'business_neighborhoods'];
begin
  foreach v_tbl in array v_tbls loop
    -- Tabela existe.
    if not exists (
      select 1
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = v_tbl and c.relkind = 'r'
    ) then
      raise exception 'A tabela public.% nao existe.', v_tbl;
    end if;

    -- RLS habilitada.
    if not (
      select c.relrowsecurity
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = v_tbl
    ) then
      raise exception 'A RLS desabilitada em public.%.', v_tbl;
    end if;

    -- Sem policies (nem publicas, nem restritas).
    if exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = v_tbl
    ) then
      raise exception 'A policy inesperada em public.% (deve permanecer sem policies).', v_tbl;
    end if;

    -- anon/authenticated SEM privilegios diretos de tabela.
    if has_table_privilege('anon', 'public.' || v_tbl, 'SELECT')
       or has_table_privilege('anon', 'public.' || v_tbl, 'INSERT')
       or has_table_privilege('anon', 'public.' || v_tbl, 'UPDATE')
       or has_table_privilege('anon', 'public.' || v_tbl, 'DELETE')
       or has_table_privilege('authenticated', 'public.' || v_tbl, 'SELECT')
       or has_table_privilege('authenticated', 'public.' || v_tbl, 'INSERT')
       or has_table_privilege('authenticated', 'public.' || v_tbl, 'UPDATE')
       or has_table_privilege('authenticated', 'public.' || v_tbl, 'DELETE') then
      raise exception 'A anon/authenticated possui privilegio direto em public.%.', v_tbl;
    end if;

    -- service_role COM DML completo.
    if not (
      has_table_privilege('service_role', 'public.' || v_tbl, 'SELECT')
      and has_table_privilege('service_role', 'public.' || v_tbl, 'INSERT')
      and has_table_privilege('service_role', 'public.' || v_tbl, 'UPDATE')
      and has_table_privilege('service_role', 'public.' || v_tbl, 'DELETE')
    ) then
      raise exception 'A service_role sem DML completo em public.%.', v_tbl;
    end if;
  end loop;

  raise notice 'A OK estrutura | 3 tabelas | RLS on | sem policies | service_role com DML';
end
$m11a$;

-- ----------------------------------------------------------------------------
-- B) Um negocio em varios bairros (N:N)
-- ----------------------------------------------------------------------------
do $m11b$
declare
  v_muni  uuid;
  v_n1    uuid;
  v_n2    uuid;
  v_biz   uuid;
  v_count integer;
begin
  insert into public.municipalities (name, state, slug)
    values ('__TWA_TESTE_MUN_B__', 'ZZ', 'twa-teste-mun-b') returning id into v_muni;
  insert into public.neighborhoods (municipality_id, name, slug)
    values (v_muni, '__TWA_TESTE_B1__', 'twa-teste-b1') returning id into v_n1;
  insert into public.neighborhoods (municipality_id, name, slug)
    values (v_muni, '__TWA_TESTE_B2__', 'twa-teste-b2') returning id into v_n2;
  insert into public.businesses (name)
    values ('__TWA_TESTE_NEG_B__') returning id into v_biz;

  insert into public.business_neighborhoods (business_id, neighborhood_id, is_primary)
    values (v_biz, v_n1, true), (v_biz, v_n2, false);

  select count(*) into v_count
    from public.business_neighborhoods where business_id = v_biz;
  if v_count <> 2 then
    raise exception 'B esperado 2 bairros para o negocio, obtido %.', v_count;
  end if;

  raise notice 'B OK um negocio em varios bairros | bairros=%', v_count;
end
$m11b$;

-- ----------------------------------------------------------------------------
-- C) No maximo um bairro principal por negocio
-- ----------------------------------------------------------------------------
do $m11c$
declare
  v_muni   uuid;
  v_n1     uuid;
  v_n2     uuid;
  v_biz    uuid;
  v_raised boolean := false;
begin
  insert into public.municipalities (name, state, slug)
    values ('__TWA_TESTE_MUN_C__', 'ZZ', 'twa-teste-mun-c') returning id into v_muni;
  insert into public.neighborhoods (municipality_id, name, slug)
    values (v_muni, '__TWA_C_B1__', 'twa-c-b1') returning id into v_n1;
  insert into public.neighborhoods (municipality_id, name, slug)
    values (v_muni, '__TWA_C_B2__', 'twa-c-b2') returning id into v_n2;
  insert into public.businesses (name)
    values ('__TWA_TESTE_NEG_C__') returning id into v_biz;

  insert into public.business_neighborhoods (business_id, neighborhood_id, is_primary)
    values (v_biz, v_n1, true);

  -- Segundo principal deve ser BLOQUEADO pelo indice unico parcial.
  begin
    insert into public.business_neighborhoods (business_id, neighborhood_id, is_primary)
      values (v_biz, v_n2, true);
  exception when unique_violation then
    v_raised := true;
  end;

  if not v_raised then
    raise exception 'C segundo bairro principal foi aceito (indice unico parcial nao atuou).';
  end if;

  raise notice 'C OK no maximo um bairro principal por negocio';
end
$m11c$;

-- ----------------------------------------------------------------------------
-- D) Municipio contem varios bairros + RESTRICT
-- ----------------------------------------------------------------------------
do $m11d$
declare
  v_muni   uuid;
  v_n1     uuid;
  v_n2     uuid;
  v_count  integer;
  v_raised boolean := false;
begin
  insert into public.municipalities (name, state, slug)
    values ('__TWA_TESTE_MUN_D__', 'ZZ', 'twa-teste-mun-d') returning id into v_muni;
  insert into public.neighborhoods (municipality_id, name, slug)
    values (v_muni, '__TWA_D_B1__', 'twa-d-b1') returning id into v_n1;
  insert into public.neighborhoods (municipality_id, name, slug)
    values (v_muni, '__TWA_D_B2__', 'twa-d-b2') returning id into v_n2;

  select count(*) into v_count
    from public.neighborhoods where municipality_id = v_muni;
  if v_count <> 2 then
    raise exception 'D esperado 2 bairros no municipio, obtido %.', v_count;
  end if;

  -- RESTRICT: nao se apaga municipio com bairros.
  begin
    delete from public.municipalities where id = v_muni;
  exception when foreign_key_violation then
    v_raised := true;
  end;
  if not v_raised then
    raise exception 'D municipio com bairros foi excluido (RESTRICT nao atuou).';
  end if;

  raise notice 'D OK municipio contem varios bairros | RESTRICT preserva a integridade';
end
$m11d$;

-- ----------------------------------------------------------------------------
-- E) CASCADE no negocio e RESTRICT no bairro
-- ----------------------------------------------------------------------------
do $m11e$
declare
  v_muni   uuid;
  v_n      uuid;
  v_biz    uuid;
  v_count  integer;
  v_raised boolean := false;
begin
  insert into public.municipalities (name, state, slug)
    values ('__TWA_TESTE_MUN_E__', 'ZZ', 'twa-teste-mun-e') returning id into v_muni;
  insert into public.neighborhoods (municipality_id, name, slug)
    values (v_muni, '__TWA_E_B1__', 'twa-e-b1') returning id into v_n;
  insert into public.businesses (name)
    values ('__TWA_TESTE_NEG_E__') returning id into v_biz;
  insert into public.business_neighborhoods (business_id, neighborhood_id, is_primary)
    values (v_biz, v_n, true);

  -- RESTRICT: bairro com associacao nao pode ser excluido.
  begin
    delete from public.neighborhoods where id = v_n;
  exception when foreign_key_violation then
    v_raised := true;
  end;
  if not v_raised then
    raise exception 'E bairro com associacao foi excluido (RESTRICT nao atuou).';
  end if;

  -- CASCADE: excluir o negocio remove apenas as associacoes dele.
  delete from public.businesses where id = v_biz;
  select count(*) into v_count
    from public.business_neighborhoods where business_id = v_biz;
  if v_count <> 0 then
    raise exception 'E associacoes nao removidas em cascata: %.', v_count;
  end if;
  -- O bairro permanece.
  if not exists (select 1 from public.neighborhoods where id = v_n) then
    raise exception 'E o bairro foi removido junto com o negocio (indesejado).';
  end if;

  raise notice 'E OK CASCADE no negocio | RESTRICT no bairro';
end
$m11e$;

-- ----------------------------------------------------------------------------
-- F) Consistencia: associacao exige bairro existente
-- ----------------------------------------------------------------------------
do $m11f$
declare
  v_biz    uuid;
  v_raised boolean := false;
begin
  insert into public.businesses (name)
    values ('__TWA_TESTE_NEG_F__') returning id into v_biz;

  begin
    insert into public.business_neighborhoods (business_id, neighborhood_id, is_primary)
      values (v_biz, gen_random_uuid(), false);
  exception when foreign_key_violation then
    v_raised := true;
  end;

  if not v_raised then
    raise exception 'F associacao com bairro inexistente foi aceita (FK nao atuou).';
  end if;

  raise notice 'F OK consistencia | associacao exige bairro existente (municipio implicito)';
end
$m11f$;

do $m11g$
begin
  raise notice 'OK testes territoriais concluidos (A estrutura, B N:N, C principal unico, D municipio/bairros, E integridade, F consistencia).';
end
$m11g$;

-- Reverte tudo: nenhum dado de producao e alterado.
rollback;
