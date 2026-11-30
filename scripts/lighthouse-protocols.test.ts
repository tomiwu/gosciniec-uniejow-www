import { describe, expect, it } from 'vitest';
import { checkProtocols, countProtocols } from './lighthouse-protocols';

const lhr = (protocols: string[]) => ({
  finalDisplayedUrl: 'https://localhost:4443/pokoje/',
  audits: {
    'network-requests': { details: { items: protocols.map((protocol) => ({ protocol })) } },
  },
});

describe('lighthouse protocols', () => {
  it('counts requests per protocol', () => {
    expect(countProtocols(lhr(['h2', 'h2', 'http/1.1']))).toEqual({ h2: 2, 'http/1.1': 1 });
  });

  it('accepts a report where all requests use h2', () => {
    expect(checkProtocols([lhr(['h2', 'h2'])])).toEqual([]);
  });

  it('reports a report with a request that does not use h2', () => {
    const errors = checkProtocols([lhr(['h2', 'http/1.1'])]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('/pokoje/');
    expect(errors[0]).toContain('http/1.1');
  });

  it('reports a report without any request', () => {
    expect(checkProtocols([lhr([])])).toHaveLength(1);
  });
});
