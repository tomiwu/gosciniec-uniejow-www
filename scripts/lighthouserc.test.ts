import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const rc = JSON.parse(readFileSync('lighthouserc.json', 'utf8')) as {
  ci: {
    collect: {
      url: string[];
      staticDistDir?: string;
      startServerCommand?: string;
      startServerReadyPattern?: string;
      numberOfRuns: number;
      settings?: { chromeFlags?: string; preset?: string; throttlingMethod?: string };
    };
    assert: { assertions: Record<string, unknown> };
  };
};

describe('lighthouserc.json', () => {
  it('measures the HTTPS and HTTP/2 server, not lhci static HTTP/1.1', () => {
    const { collect } = rc.ci;
    expect(collect.staticDistDir).toBeUndefined();
    expect(collect.startServerCommand).toContain('scripts/serve-https.ts');
    expect(collect.startServerReadyPattern).toBeTruthy();
    expect(collect.url.length).toBeGreaterThan(0);
    for (const url of collect.url) expect(url).toMatch(/^https:\/\/localhost:\d+\//);
  });

  it('lets Chrome accept the local certificate', () => {
    expect(rc.ci.collect.settings?.chromeFlags).toContain('--ignore-certificate-errors');
  });

  it('keeps the routes, the run count and the budgets', () => {
    const paths = rc.ci.collect.url.map((u) => new URL(u).pathname);
    expect(paths).toEqual(['/', '/pokoje/', '/pakiety/', '/blog/']);
    expect(rc.ci.collect.numberOfRuns).toBe(3);
    expect(rc.ci.assert.assertions['largest-contentful-paint']).toEqual([
      'error',
      { maxNumericValue: 2500, aggregationMethod: 'median-run' },
    ]);
    expect(rc.ci.assert.assertions['categories:accessibility']).toEqual(['warn', { minScore: 1 }]);
  });

  it('keeps the default Lighthouse throttling profile', () => {
    expect(rc.ci.collect.settings?.preset).toBeUndefined();
    expect(rc.ci.collect.settings?.throttlingMethod).toBeUndefined();
  });
});
