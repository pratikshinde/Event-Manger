// Tells the server when the app breaks in someone's browser, so it shows up in its log. Only the error itself
// and the page path are sent. Without a server this does nothing.

let sent = 0;

function report(error: unknown, fallback: string) {
  if (sent >= 5) return;
  sent++;
  const e = error instanceof Error ? error : null;
  void fetch('/api/client-error', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: e ? `${e.name}: ${e.message}` : String(error ?? fallback), stack: e?.stack ?? '', page: location.pathname }),
  }).catch(() => {});
}

export function reportErrors() {
  window.addEventListener('error', (e) => report(e.error, e.message));
  window.addEventListener('unhandledrejection', (e) => report(e.reason, 'rejected promise'));
}
