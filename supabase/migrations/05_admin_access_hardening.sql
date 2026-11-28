-- ============================================================================
-- Endurecimento do acesso administrativo
-- ----------------------------------------------------------------------------
-- Esta migração é ESTRITAMENTE ADITIVA e NÃO DESTRUTIVA:
--   * nenhuma linha é excluída;
--   * nenhuma conta é removida;
--   * nenhuma política existente é alterada.
--
-- Contexto:
--   A autorização de administração é decidida no SERVIDOR (server/auth.ts),
--   comparando o e-mail da identidade autenticada verificada pelo Supabase com
--   o e-mail autorizado (variável de ambiente ADMIN_EMAIL, padrão
--   dsdodo18@hotmail.com). O papel efetivo é derivado dessa checagem.
--
--   Esta migração adiciona uma DEFESA EM PROFUNDIDADE no banco: impede que um
--   usuário comum recupere privilégios administrativos alterando a coluna
--   `role` do próprio registro em `public.profiles` (ex.: pela policy
--   "Users update own profile"), mesmo que a API seja contornada.
--
-- Mecanismo:
--   Trigger BEFORE UPDATE que bloqueia a alteração da coluna `role` quando a
--   requisição vem de cliente final (papel de JWT 'authenticated' ou 'anon').
--   Conexões de serviço (service_role) e execuções administrativas diretas
--   (ex.: SQL Editor, 03_admin_user.sql) permanecem autorizadas a definir
--   papéis, pois nesses contextos auth.role() não é 'authenticated'/'anon'.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Trigger de proteção da coluna `role`
-- ----------------------------------------------------------------------------
create or replace function public.prevent_profile_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  jwt_role text := coalesce(auth.role(), '');
begin
  if new.role is distinct from old.role then
    -- Bloqueia apenas requisições de cliente final. Service role, o backend
    -- (service role) e execuções administrativas diretas seguem permitidos.
    if jwt_role in ('authenticated', 'anon') then
      raise exception 'Alteracao do campo "role" nao e permitida para usuarios autenticados.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists prevent_profile_role_escalation on public.profiles;
create trigger prevent_profile_role_escalation
  before update on public.profiles
  for each row
  execute function public.prevent_profile_role_escalation();

-- ----------------------------------------------------------------------------
-- Reversão (manual, SOMENTE se necessário):
--   drop trigger if exists prevent_profile_role_escalation on public.profiles;
--   drop function if exists public.prevent_profile_role_escalation();
-- ============================================================================
