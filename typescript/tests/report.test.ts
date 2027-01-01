import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildReport, formatJson, formatTable } from '../src/report.js';
import type { FileReadResult } from '../src/types.js';

const SAMPLE_FILES: readonly FileReadResult[] = [
  {
    filePath: 'file1.csv',
    rowsSkipped: 1,
    rows: [
      {
        date: '2026-12-01',
        campaign: 'beta',
        clicks: 100,
        costUsd: 33.335,
        conversions: 3,
      },
      {
        date: '2026-12-01',
        campaign: 'alpha',
        clicks: 50,
        costUsd: 25.0,
        conversions: 0,
      },
    ],
  },
  {
    filePath: 'file2.csv',
    rowsSkipped: 2,
    rows: [
      {
        date: '2026-12-02',
        campaign: 'beta',
        clicks: 20,
        costUsd: 10.0,
        conversions: 1,
      },
      {
        date: '2026-12-02',
        campaign: 'gamma',
        clicks: 0,
        costUsd: 0,
        conversions: 0,
      },
      {
        date: '2026-12-02',
        campaign: 'delta',
        clicks: 10,
        costUsd: 40.0,
        conversions: 2,
      },
    ],
  },
];

void describe('buildReport', () => {
  void it('aggregates rows across multiple files, rounds metrics, and nulls zero-denominator ratios', () => {
    const report = buildReport(SAMPLE_FILES, 'campaign');

    assert.equal(report.rows_processed, 5);
    assert.equal(report.rows_skipped, 3);
    assert.deepEqual(report.totals, {
      clicks: 180,
      cost_usd: 108.34,
      conversions: 6,
    });

    assert.deepEqual(report.campaigns, [
      {
        campaign: 'alpha',
        clicks: 50,
        cost_usd: 25,
        conversions: 0,
        cpc: 0.5,
        cvr: 0,
        cpa: null,
      },
      {
        campaign: 'beta',
        clicks: 120,
        cost_usd: 43.34,
        conversions: 4,
        cpc: 0.3611,
        cvr: 0.0333,
        cpa: 10.83,
      },
      {
        campaign: 'delta',
        clicks: 10,
        cost_usd: 40,
        conversions: 2,
        cpc: 4,
        cvr: 0.2,
        cpa: 20,
      },
      {
        campaign: 'gamma',
        clicks: 0,
        cost_usd: 0,
        conversions: 0,
        cpc: null,
        cvr: null,
        cpa: null,
      },
    ]);
  });

  void it('sorts correctly for every SortField with null CPA last', () => {
    const names = (sort: Parameters<typeof buildReport>[1]): string[] =>
      buildReport(SAMPLE_FILES, sort).campaigns.map((c) => c.campaign);

    assert.deepEqual(names('campaign'), ['alpha', 'beta', 'delta', 'gamma']);
    assert.deepEqual(names('clicks'), ['beta', 'alpha', 'delta', 'gamma']);
    assert.deepEqual(names('cost'), ['beta', 'delta', 'alpha', 'gamma']);
    assert.deepEqual(names('conversions'), ['beta', 'delta', 'alpha', 'gamma']);
    assert.deepEqual(names('cpa'), ['delta', 'beta', 'alpha', 'gamma']);
  });
});

void describe('formatJson', () => {
  void it('emits valid pretty-printed JSON matching the report object', () => {
    const report = buildReport(SAMPLE_FILES, 'campaign');
    const json = formatJson(report);
    assert.deepEqual(JSON.parse(json), report);
    assert.ok(json.includes('\n  "rows_processed": 5'));
  });
});

void describe('formatTable', () => {
  void it('renders headers, campaign rows, null dashes, total row, and footer', () => {
    const report = buildReport(SAMPLE_FILES, 'campaign');
    const table = formatTable(report);

    assert.match(table, /^Campaign\s+Clicks\s+Cost \(\$\)\s+Conv\s+CPC\s+CVR\s+CPA/m);
    assert.match(table, /^gamma\s+0\s+0\.00\s+0\s+-\s+-\s+-$/m);
    assert.match(table, /^TOTAL\s+180\s+108\.34\s+6\s+-\s+-\s+-$/m);
    assert.match(table, /Rows processed: 5, skipped: 3$/);
  });

  void it('renders empty state when there are no campaigns', () => {
    const report = buildReport([], 'campaign');
    const table = formatTable(report);

    assert.match(table, /\(no campaign data\)/);
    assert.match(table, /Rows processed: 0, skipped: 0$/);
  });
});
