type HeaderReader = { get(name: string): string | null };
export function isEmbeddedFrameRequest(headers: HeaderReader, isHttps: boolean): boolean;
export function authCookiePartitionPatch(
  headers: HeaderReader,
  isHttps: boolean,
): { sameSite?: 'none'; secure?: boolean; partitioned?: boolean };
export function duplicateAuthCookieNames(cookieHeader: string | null | undefined): string[];
export function stalePartitionedAuthCookieClears(
  cookieHeader: string | null | undefined,
  context: { embedded: boolean; isHttps: boolean },
): string[];
