'use client';

import { loadCookieConsent } from './load-cmp';

/** Footer control: open the CMP preferences modal. */
export function openCookiePreferences(): void {
  void loadCookieConsent().then((CookieConsent) => CookieConsent.showPreferences());
}
