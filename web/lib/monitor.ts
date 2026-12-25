// "Monitor" button: asks our API (/api/monitor/login-link) for a one-time login link to the tracking platform
// and opens it in a new tab. The platform token and the customer's platform id stay on our server; the browser
// only gets the short-lived link. Browser-only; needs a logged-in customer.

import { authRequest } from './auth';

type LoginLink = { url: string; expires_at: string | null };

// Must be called straight from the click: the tab is opened before the request (browsers block tabs opened
// later), then sent to the link. Falls back to this tab if pop-ups are blocked.
// Throws AuthApiError (message is shown to the customer); the empty tab is closed then.
export async function openMonitor(): Promise<void> {
  const tab = window.open('', '_blank');
  if (tab) {
    tab.opener = null; // the platform page can't reach back into our site
    tab.document.title = 'Opening live tracking…';
  }
  try {
    const link = await authRequest<LoginLink>('POST', '/api/monitor/login-link');
    if (tab && !tab.closed) tab.location.replace(link.url);
    else window.location.assign(link.url);
  } catch (err) {
    tab?.close();
    throw err;
  }
}
