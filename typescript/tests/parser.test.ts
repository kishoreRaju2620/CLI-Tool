import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { Logger, type Writer } from '../src/logger.js';
import { readClicksFile, splitCsvLine, validateRow } from '../src/parser.js';
import { InputError, StrictValidationError } from '../src/types.js';

const DEFAULT_HEADER = {
  date: 0,
  campaign: 1,
  clicks: 2,
  cost_usd: 3,
  conversions: 4,
};

function createBufferWriter(): { writer: Writer; output: () => string } {
  const chunks: string[] = [];
  return {
    writer: {
      write(chunk: string): void {
        chunks.push(chunk);
      },
    },
    output: () => chunks.join(''),
  };
}

async function withTempFile(
  contents: string,
  fn: (filePath: string) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), 'ad-report-parser-'));
  const filePath = path.join(dir, 'data.csv');
  try {
    await writeFile(filePath, contents, 'utf8');
    await fn(filePath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

void describe('splitCsvLine', () => {
  void it('splits simple unquoted fields', () => {
    const result = splitCsvLine('2026-12-01,brand_search,120,48.00,15');
    assert.deepEqual(result, {
      ok: true,
      value: ['2026-12-01', 'brand_search', '120', '48.00', '15'],
    });
  });

  void it('handles quoted fields with commas', () => {
    const result = splitCsvLine('2026-12-01,"brand, search",120,48.00,15');
    assert.deepEqual(result, {
      ok: true,
      value: ['2026-12-01', 'brand, search', '120', '48.00', '15'],
    });
  });

  void it('handles escaped double quotes inside quoted fields', () => {
    const result = splitCsvLine('2026-12-01,"spring ""vip"" launch",10,5.00,1');
    assert.deepEqual(result, {
      ok: true,
      value: ['2026-12-01', 'spring "vip" launch', '10', '5.00', '1'],
    });
  });

  void it('returns an error on an unclosed quote', () => {
    const result = splitCsvLine('2026-12-01,"unclosed,10,5.00,1');
    assert.equal(result.ok, false);
    assert.match(result.error, /unclosed/i);
  });
});

void describe('validateRow', () => {
  void it('accepts a valid row and trims whitespace', () => {
    const result = validateRow(DEFAULT_HEADER, [
      ' 2026-12-01 ',
      ' brand_search ',
      ' 120 ',
      ' 48.50 ',
      ' 12 ',
    ]);
    assert.deepEqual(result, {
      ok: true,
      value: {
        date: '2026-12-01',
        campaign: 'brand_search',
        clicks: 120,
        costUsd: 48.5,
        conversions: 12,
      },
    });
  });

  void it('rejects invalid calendar dates', () => {
    for (const badDate of ['2026-13-01', '2026-02-30', '2026-02-29', '12-01-2026']) {
      const result = validateRow(DEFAULT_HEADER, [
        badDate,
        'brand_search',
        '10',
        '5.00',
        '1',
      ]);
      assert.equal(result.ok, false, `expected ${badDate} to be invalid`);
    }
  });

  void it('rejects an empty or whitespace-only campaign', () => {
    const result = validateRow(DEFAULT_HEADER, [
      '2026-12-01',
      '   ',
      '10',
      '5.00',
      '1',
    ]);
    assert.equal(result.ok, false);
    assert.match(result.error, /campaign/i);
  });

  void it('rejects negative and non-integer clicks', () => {
    for (const badClicks of ['-1', '12.5', 'abc', '']) {
      const result = validateRow(DEFAULT_HEADER, [
        '2026-12-01',
        'brand_search',
        badClicks,
        '5.00',
        '0',
      ]);
      assert.equal(result.ok, false, `expected clicks '${badClicks}' to be invalid`);
    }
  });

  void it('rejects negative, NaN, Infinity, and empty cost_usd', () => {
    for (const badCost of ['-0.01', 'NaN', 'Infinity', 'free', '']) {
      const result = validateRow(DEFAULT_HEADER, [
        '2026-12-01',
        'brand_search',
        '10',
        badCost,
        '1',
      ]);
      assert.equal(result.ok, false, `expected cost '${badCost}' to be invalid`);
    }
  });

  void it('rejects conversions greater than clicks', () => {
    const result = validateRow(DEFAULT_HEADER, [
      '2026-12-01',
      'brand_search',
      '5',
      '10.00',
      '6',
    ]);
    assert.equal(result.ok, false);
    assert.match(result.error, /conversions/i);
  });
});

void describe('readClicksFile', () => {
  void it('throws InputError for an empty file', async () => {
    const buf = createBufferWriter();
    const logger = new Logger('WARNING', buf.writer);
    await withTempFile('\n   \n', async (filePath) => {
      await assert.rejects(
        () => readClicksFile(filePath, { strict: false }, logger),
        InputError,
      );
    });
  });

  void it('throws InputError when required header columns are missing', async () => {
    const buf = createBufferWriter();
    const logger = new Logger('WARNING', buf.writer);
    await withTempFile('date,campaign,clicks\n2026-12-01,a,1\n', async (filePath) => {
      await assert.rejects(
        () => readClicksFile(filePath, { strict: false }, logger),
        (err: unknown) =>
          err instanceof InputError &&
          err.message.includes('cost_usd') &&
          err.message.includes('conversions'),
      );
    });
  });

  void it('supports reordered headers, extra columns, and blank lines', async () => {
    const csv = [
      '\uFEFFcampaign,extra,conversions,cost_usd,clicks,date',
      '',
      'alpha,ignored,2,10.00,20,2026-12-01',
      '   ',
    ].join('\n');
    const buf = createBufferWriter();
    const logger = new Logger('INFO', buf.writer);

    await withTempFile(csv, async (filePath) => {
      const result = await readClicksFile(filePath, { strict: true }, logger);
      assert.equal(result.rowsSkipped, 0);
      assert.deepEqual(result.rows, [
        {
          date: '2026-12-01',
          campaign: 'alpha',
          clicks: 20,
          costUsd: 10,
          conversions: 2,
        },
      ]);
    });
    assert.match(buf.output(), /INFO: Loaded 1 row\(s\)/);
  });

  void it('skips invalid rows and logs warnings when strict is false', async () => {
    const csv = [
      'date,campaign,clicks,cost_usd,conversions',
      '2026-12-01,alpha,10,5.00,1',
      '2026-13-01,beta,10,5.00,1',
      '2026-12-02,"unclosed,10,5.00,1',
      '2026-12-03,alpha,20,15.00,2',
    ].join('\n');
    const buf = createBufferWriter();
    const logger = new Logger('WARNING', buf.writer);

    await withTempFile(csv, async (filePath) => {
      const result = await readClicksFile(filePath, { strict: false }, logger);
      assert.equal(result.rows.length, 2);
      assert.equal(result.rowsSkipped, 2);
    });
    assert.match(buf.output(), /WARNING: Skipping invalid row/);
  });

  void it('throws StrictValidationError on first invalid row when strict is true', async () => {
    const csv = [
      'date,campaign,clicks,cost_usd,conversions',
      '2026-12-01,alpha,10,5.00,1',
      '2026-02-30,beta,10,5.00,1',
      '2026-12-03,gamma,20,15.00,2',
    ].join('\n');
    const buf = createBufferWriter();
    const logger = new Logger('WARNING', buf.writer);

    await withTempFile(csv, async (filePath) => {
      await assert.rejects(
        () => readClicksFile(filePath, { strict: true }, logger),
        (err: unknown) => err instanceof StrictValidationError && err.exitCode === 2,
      );
    });
  });
});
