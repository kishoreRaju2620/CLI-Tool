import type { CampaignSummary, FileReadResult, Report, SortField } from './types.js';

interface CampaignAccumulator {
  clicks: number;
  costUsd: number;
  conversions: number;
}

function roundTo(value: number, decimals: number): number {
  const rounded = Number(value.toFixed(decimals));
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function sortBy<T>(items: readonly T[], compare: (a: T, b: T) => number): T[] {
  return [...items].sort(compare);
}

function compareCampaigns(
  sort: SortField,
): (a: CampaignSummary, b: CampaignSummary) => number {
  return (a, b) => {
    switch (sort) {
      case 'campaign':
        return a.campaign.localeCompare(b.campaign);
      case 'clicks':
        return b.clicks - a.clicks || a.campaign.localeCompare(b.campaign);
      case 'cost':
        return b.cost_usd - a.cost_usd || a.campaign.localeCompare(b.campaign);
      case 'conversions':
        return b.conversions - a.conversions || a.campaign.localeCompare(b.campaign);
      case 'cpa': {
        if (a.cpa === null && b.cpa === null) {
          return a.campaign.localeCompare(b.campaign);
        }
        if (a.cpa === null) return 1;
        if (b.cpa === null) return -1;
        return b.cpa - a.cpa || a.campaign.localeCompare(b.campaign);
      }
    }
  };
}

export function buildReport(
  fileResults: readonly FileReadResult[],
  sort: SortField,
): Report {
  const byCampaign = new Map<string, CampaignAccumulator>();
  let rowsProcessed = 0;
  let rowsSkipped = 0;
  let totalClicks = 0;
  let totalCostUsd = 0;
  let totalConversions = 0;

  for (const result of fileResults) {
    rowsSkipped += result.rowsSkipped;
    for (const row of result.rows) {
      rowsProcessed += 1;
      totalClicks += row.clicks;
      totalCostUsd += row.costUsd;
      totalConversions += row.conversions;

      const existing = byCampaign.get(row.campaign);
      if (existing !== undefined) {
        existing.clicks += row.clicks;
        existing.costUsd += row.costUsd;
        existing.conversions += row.conversions;
      } else {
        byCampaign.set(row.campaign, {
          clicks: row.clicks,
          costUsd: row.costUsd,
          conversions: row.conversions,
        });
      }
    }
  }

  const summaries: CampaignSummary[] = [];
  for (const [campaign, acc] of byCampaign.entries()) {
    summaries.push({
      campaign,
      clicks: acc.clicks,
      cost_usd: roundTo(acc.costUsd, 2),
      conversions: acc.conversions,
      cpc: acc.clicks > 0 ? roundTo(acc.costUsd / acc.clicks, 4) : null,
      cvr: acc.clicks > 0 ? roundTo(acc.conversions / acc.clicks, 4) : null,
      cpa: acc.conversions > 0 ? roundTo(acc.costUsd / acc.conversions, 2) : null,
    });
  }

  return {
    rows_processed: rowsProcessed,
    rows_skipped: rowsSkipped,
    totals: {
      clicks: totalClicks,
      cost_usd: roundTo(totalCostUsd, 2),
      conversions: totalConversions,
    },
    campaigns: sortBy(summaries, compareCampaigns(sort)),
  };
}

export function formatJson(report: Report): string {
  return JSON.stringify(report, null, 2);
}

function formatNullable(value: number | null, decimals: number): string {
  return value === null ? '-' : value.toFixed(decimals);
}

export function formatTable(report: Report): string {
  const headers = [
    'Campaign',
    'Clicks',
    'Cost ($)',
    'Conv',
    'CPC',
    'CVR',
    'CPA',
  ] as const;
  const rows: string[][] = report.campaigns.map((c) => [
    c.campaign,
    String(c.clicks),
    c.cost_usd.toFixed(2),
    String(c.conversions),
    formatNullable(c.cpc, 4),
    formatNullable(c.cvr, 4),
    formatNullable(c.cpa, 2),
  ]);

  const totalRow = [
    'TOTAL',
    String(report.totals.clicks),
    report.totals.cost_usd.toFixed(2),
    String(report.totals.conversions),
    '-',
    '-',
    '-',
  ];

  const allRows: string[][] = [[...headers], ...rows, totalRow];
  const widths = headers.map((_, colIdx) =>
    Math.max(...allRows.map((row) => (row[colIdx] ?? '').length)),
  );

  const renderRow = (cells: readonly string[]): string =>
    cells
      .map((cell, colIdx) => {
        const width = widths[colIdx] ?? 0;
        return colIdx === 0 ? cell.padEnd(width) : cell.padStart(width);
      })
      .join('  ');

  const separator = widths.map((w) => '-'.repeat(w)).join('  ');
  const lines = [renderRow(headers), separator];
  if (rows.length === 0) {
    lines.push('(no campaign data)');
  } else {
    for (const row of rows) {
      lines.push(renderRow(row));
    }
  }
  lines.push(separator);
  lines.push(renderRow(totalRow));
  lines.push(
    `Rows processed: ${String(report.rows_processed)}, skipped: ${String(report.rows_skipped)}`,
  );
  return lines.join('\n');
}
