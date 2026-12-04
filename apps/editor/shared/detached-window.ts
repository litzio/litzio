export const DETACHED_TAB_PARAMETER = "detachedTab";

export function detachedTabToken(url: string): string | null {
  const token = new URL(url).searchParams.get(DETACHED_TAB_PARAMETER);
  return token && /^[a-f0-9-]{36}$/.test(token) ? token : null;
}
