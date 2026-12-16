// A browser endpoint belongs to this device. Leave the user's other devices alone.
export async function siteLogout(csrf) {
  const headers = { 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    const sub = await registration?.pushManager?.getSubscription();
    if (sub) {
      await fetch('/api/notifications/subscriptions', {
        method:'DELETE', headers, body:JSON.stringify({endpoint:sub.endpoint}),
        redirect:'error', signal:AbortSignal.timeout(4000),
      }).catch(()=>{});
      await sub.unsubscribe();
    }
  } catch { /* A disabled push service must not prevent logout. */ }
  const response = await fetch('/api/logout', {method:'POST',headers,body:'{}',redirect:'error'});
  if (!response.ok && response.status !== 401) throw Error('Could not sign out. Please retry.');
  try { localStorage.removeItem('wickcentral-offline-consent'); } catch {}
  await globalThis.caches?.delete('wickcentral-private-v1').catch(()=>{});
}
