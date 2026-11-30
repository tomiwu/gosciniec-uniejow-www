// Print the network protocol of each Lighthouse run and fail when a request does not use h2 (issue #90).
// Usage: tsx scripts/lighthouse-protocols.ts [dir=.lighthouseci]
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

type Lhr = {
  finalDisplayedUrl?: string;
  finalUrl?: string;
  audits: { 'network-requests'?: { details?: { items?: { protocol?: string }[] } } };
};

export function countProtocols(lhr: Lhr): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of lhr.audits['network-requests']?.details?.items ?? []) {
    const protocol = item.protocol ?? 'unknown';
    counts[protocol] = (counts[protocol] ?? 0) + 1;
  }
  return counts;
}

/** Returns a list of error messages. An empty list means all requests of all runs use h2. */
export function checkProtocols(lhrs: readonly Lhr[]): string[] {
  const errors: string[] = [];
  for (const lhr of lhrs) {
    const url = lhr.finalDisplayedUrl ?? lhr.finalUrl ?? 'unknown URL';
    const counts = countProtocols(lhr);
    const others = Object.keys(counts).filter((p) => p !== 'h2');
    if (Object.keys(counts).length === 0) errors.push(`${url}: no network requests found`);
    else if (others.length > 0) errors.push(`${url}: not h2: ${others.join(', ')}`);
  }
  return errors;
}

function main() {
  const dir = process.argv[2] ?? '.lighthouseci';
  const files = readdirSync(dir).filter((f) => /^lhr-.*\.json$/.test(f));
  const lhrs = files.map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Lhr);
  for (const lhr of lhrs) {
    const url = lhr.finalDisplayedUrl ?? lhr.finalUrl;
    process.stdout.write(`${url} protocols: ${JSON.stringify(countProtocols(lhr))}\n`);
  }
  const errors = lhrs.length === 0 ? [`no Lighthouse reports in ${dir}`] : checkProtocols(lhrs);
  for (const error of errors) process.stderr.write(`ERROR ${error}\n`);
  if (errors.length > 0) process.exit(1);
  process.stdout.write(`OK: all requests of ${lhrs.length} runs use h2\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
