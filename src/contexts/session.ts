export const SESSION_VERSION = "2";
export const SESSION_VERSION_KEY = "tem-aki-session-version";

/**
 * Indica se a sessão persistida é anterior à correção que passou a confiar no
 * papel administrativo resolvido pelo servidor. Sessões gravadas antes dessa
 * correção podem conter um `role` incorreto (ex.: `user` para a conta admin),
 * então devem ser descartadas para exigir novo login.
 */
export function isStaleStoredSession(storedVersion: string | null): boolean {
    return storedVersion !== SESSION_VERSION;
}
