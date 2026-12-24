// Static builds opt out before any network request is made.
export async function fetchPushConfiguration(enabled: boolean): Promise<string | null> {
  if (!enabled) return null;
  const response = await fetch('/api/push/public-key', { signal: AbortSignal.timeout(4000) });
  if (!response.ok) return null;
  const { publicKey } = await response.json();
  return typeof publicKey === 'string' && publicKey.trim() ? publicKey : null;
}
