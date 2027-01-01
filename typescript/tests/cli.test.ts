import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { runCli } from '../src/cli.js';
import type { Report } from '../src/types.js';

const SAMPLE_DIR = path.resolve(import.meta.dirname, '../../../sample-data');
const VALID_CSV = path.join(SAMPLE_DIR, 'clicks_valid.csv');
const MALFORMED_CSV = path.join(SAMPLE_DIR, 'clicks_malformed.csv');
const EMPTY_CSV = path.join(SAMPLE_DIR, 'clicks_empty.csv');

interface CapturedRun {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

async function execCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = {},
): Promise<CapturedRun> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(argv, {
    stdout: {
      write(chunk: string): void {
        out.push(chunk);
      },
    },
    stderr: {
      write(chunk: string): void {
        err.push(chunk);
      },
    },
    env,
  });
  return { code, stdout: out.join(''), stderr: err.join('') };
}

void describe('runCli', () => {
  void it('prints help text and exits 0 with --help', async () => {
    const res = await execCli(['--help']);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Usage: ad-report/);
    assert.equal(res.stderr, '');
  });

  void it('reports valid CSV in JSON format', async () => {
    const res = await execCli([VALID_CSV, '--format', 'json']);
    assert.equal(res.code, 0);
    assert.equal(res.stderr, '');

    const report = JSON.parse(res.stdout) as Report;
    assert.equal(report.rows_processed, 6);
    assert.equal(report.rows_skipped, 0);
    assert.deepEqual(report.totals, {
      clicks: 645,
      cost_usd: 370.5,
      conversions: 51,
    });
    assert.deepEqual(
      report.campaigns.map((c) => c.campaign),
      ['brand_search', 'retargeting', 'winter_promo'],
    );
  });

  void it('skips invalid rows by default on clicks_malformed.csv', async () => {
    const res = await execCli([MALFORMED_CSV, '--format', 'json']);
    assert.equal(res.code, 0);
    assert.match(res.stderr, /WARNING: Skipping invalid row/);

    const report = JSON.parse(res.stdout) as Report;
    assert.equal(report.rows_processed, 3);
    assert.equal(report.rows_skipped, 6);
    assert.deepEqual(report.totals, {
      clicks: 180,
      cost_usd: 75,
      conversions: 18,
    });
  });

  void it('exits 2 on clicks_malformed.csv with --strict', async () => {
    const res = await execCli([MALFORMED_CSV, '--strict']);
    assert.equal(res.code, 2);
    assert.equal(res.stdout, '');
    assert.match(res.stderr, /^ERROR:/);
  });

  void it('succeeds with empty report on clicks_empty.csv', async () => {
    const res = await execCli([EMPTY_CSV, '--format', 'json']);
    assert.equal(res.code, 0);
    assert.equal(res.stderr, '');

    const report = JSON.parse(res.stdout) as Report;
    assert.equal(report.rows_processed, 0);
    assert.equal(report.rows_skipped, 0);
    assert.deepEqual(report.campaigns, []);
  });

  void it('aggregates multiple CSV files in one invocation', async () => {
    const res = await execCli([VALID_CSV, MALFORMED_CSV, '--format', 'json']);
    assert.equal(res.code, 0);

    const report = JSON.parse(res.stdout) as Report;
    assert.equal(report.rows_processed, 9);
    assert.equal(report.rows_skipped, 6);
    assert.deepEqual(report.totals, {
      clicks: 825,
      cost_usd: 445.5,
      conversions: 69,
    });
  });

  void it('respects AD_REPORT_FORMAT and AD_REPORT_LOG_LEVEL env vars', async () => {
    const res = await execCli([VALID_CSV], {
      AD_REPORT_FORMAT: 'json',
      AD_REPORT_LOG_LEVEL: 'INFO',
    });
    assert.equal(res.code, 0);
    assert.match(res.stderr, /INFO: Loaded 6 row\(s\)/);

    const report = JSON.parse(res.stdout) as Report;
    assert.equal(report.rows_processed, 6);
  });

  void it('exits 1 when a file does not exist', async () => {
    const missing = path.join(SAMPLE_DIR, 'does_not_exist.csv');
    const res = await execCli([missing]);
    assert.equal(res.code, 1);
    assert.equal(res.stdout, '');
    assert.match(res.stderr, /^ERROR: Failed to read/);
  });

  void it('exits 1 on invalid env vars or missing file args', async () => {
    const badFormat = await execCli([VALID_CSV], { AD_REPORT_FORMAT: 'xml' });
    assert.equal(badFormat.code, 1);
    assert.match(badFormat.stderr, /AD_REPORT_FORMAT/);

    const noArgs = await execCli([]);
    assert.equal(noArgs.code, 1);
    assert.match(noArgs.stderr, /Missing required CSV file path/);
  });
});
