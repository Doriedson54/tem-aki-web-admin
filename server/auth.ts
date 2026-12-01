import { getSupabaseAdmin, getSupabaseAnon } from './supabase.js';

export type AuthUser = {
  id: string;
  email?: string;
  role?: string;
};

type RequestWithHeaders = {
  headers?: Record<string, string | string[] | undefined>;
};

type HttpError = Error & { statusCode?: number };

/**
 * Conta administrativa exclusiva.
 *
 * A autorização administrativa é decidida no servidor: apenas o e-mail
 * autenticado e verificado pelo Supabase pode efetivar o papel `admin`.
 * O valor padrão pode ser sobrescrito pela variável de ambiente `ADMIN_EMAIL`
 * (configurada na Vercel). O e-mail não é segredo, então não há credencial
 * embutida no código.
 */
const DEFAULT_ADMIN_EMAIL = 'dsdodo18@hotmail.com';

export function normalizeEmail(email?: string | null): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function getAuthorizedAdminEmail(): string {
  return normalizeEmail(process.env.ADMIN_EMAIL) || DEFAULT_ADMIN_EMAIL;
}

export function isAuthorizedAdminEmail(email?: string | null): boolean {
  const normalized = normalizeEmail(email);
  return normalized.length > 0 && normalized === getAuthorizedAdminEmail();
}

/**
 * Resolve o papel efetivo do usuário.
 *
 * O papel `admin` só é concedido à conta autorizada (`ADMIN_EMAIL`). Qualquer
 * outro perfil marcado como `admin` é rebaixado para `user`, de modo que a
 * decisão nunca dependa de dados editáveis pelo próprio usuário.
 */
export function resolveEffectiveRole(profileRole: string | null | undefined, email?: string | null): string {
  const role = profileRole || 'user';
  if (role === 'admin' && !isAuthorizedAdminEmail(email)) return 'user';
  return role;
}

export function getBearerToken(req: RequestWithHeaders): string | null {
  const header = req.headers?.authorization || req.headers?.Authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1] : null;
}

export async function requireAuthFromToken(token: string | null): Promise<AuthUser> {
  if (!token) {
    const err = new Error('Unauthorized');
    (err as HttpError).statusCode = 401;
    throw err;
  }

  const supabaseAnon = getSupabaseAnon();
  const { data, error } = await supabaseAnon.auth.getUser(token);
  if (error || !data?.user) {
    const err = new Error(`Unauthorized${error?.message ? `: ${error.message}` : ''}`);
    (err as HttpError).statusCode = 401;
    throw err;
  }

  const user: AuthUser = { id: data.user.id, email: data.user.email || undefined };

  const supabaseAdmin = getSupabaseAdmin();
  const profileRes = await supabaseAdmin.from('profiles').select('role').eq('id', user.id).maybeSingle();

  user.role = resolveEffectiveRole(!profileRes.error ? profileRes.data?.role : null, user.email);

  return user;
}

export async function requireAuth(req: RequestWithHeaders): Promise<AuthUser> {
  return requireAuthFromToken(getBearerToken(req));
}

export function requireRole(user: AuthUser, allowedRoles: string[]) {
  if (!user.role || !allowedRoles.includes(user.role)) {
    const err = new Error('Forbidden');
    (err as HttpError).statusCode = 403;
    throw err;
  }
}
