/**
 * Loads the consent library and its stylesheet on demand (issue #89).
 * Both stay out of the first render: the stylesheet does not block the first paint, and the
 * library code is not in the first-load bundle. The promise resolves after the stylesheet
 * is ready, so the banner never shows without its styles.
 */
export function loadCookieConsent() {
  return Promise.all([
    import('vanilla-cookieconsent'),
    import('vanilla-cookieconsent/dist/cookieconsent.css'),
  ]).then(([library]) => library);
}
