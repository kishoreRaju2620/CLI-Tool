"""Aggregation, sorting, and output formatting for ad-click reports."""

from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import asdict, dataclass

from ad_report.models import CampaignSummary, FileReadResult, Report, ReportTotals, SortField


@dataclass
class _Accumulator:
    clicks: int = 0
    cost_usd: float = 0.0
    conversions: int = 0


def _round(value: float, decimals: int) -> float:
    rounded = round(value, decimals)
    return 0.0 if rounded == 0.0 else rounded


def _sort_campaigns(campaigns: Sequence[CampaignSummary], sort: SortField) -> list[CampaignSummary]:
    if sort == "campaign":
        return sorted(campaigns, key=lambda c: c.campaign)
    if sort == "clicks":
        return sorted(campaigns, key=lambda c: (-c.clicks, c.campaign))
    if sort == "cost":
        return sorted(campaigns, key=lambda c: (-c.cost_usd, c.campaign))
    if sort == "conversions":
        return sorted(campaigns, key=lambda c: (-c.conversions, c.campaign))
    return sorted(
        campaigns,
        key=lambda c: (c.cpa is None, -(c.cpa if c.cpa is not None else 0.0), c.campaign),
    )


def build_report(file_results: Sequence[FileReadResult], sort: SortField) -> Report:
    """Aggregate validated rows across all files into a sorted Report."""
    by_campaign: dict[str, _Accumulator] = {}
    rows_processed = 0
    rows_skipped = 0
    total_clicks = 0
    total_cost_usd = 0.0
    total_conversions = 0

    for result in file_results:
        rows_skipped += result.rows_skipped
        for row in result.rows:
            rows_processed += 1
            total_clicks += row.clicks
            total_cost_usd += row.cost_usd
            total_conversions += row.conversions

            acc = by_campaign.get(row.campaign)
            if acc is None:
                acc = _Accumulator()
                by_campaign[row.campaign] = acc
            acc.clicks += row.clicks
            acc.cost_usd += row.cost_usd
            acc.conversions += row.conversions

    summaries = [
        CampaignSummary(
            campaign=campaign,
            clicks=acc.clicks,
            cost_usd=_round(acc.cost_usd, 2),
            conversions=acc.conversions,
            cpc=_round(acc.cost_usd / acc.clicks, 4) if acc.clicks > 0 else None,
            cvr=_round(acc.conversions / acc.clicks, 4) if acc.clicks > 0 else None,
            cpa=_round(acc.cost_usd / acc.conversions, 2) if acc.conversions > 0 else None,
        )
        for campaign, acc in by_campaign.items()
    ]

    return Report(
        rows_processed=rows_processed,
        rows_skipped=rows_skipped,
        totals=ReportTotals(
            clicks=total_clicks,
            cost_usd=_round(total_cost_usd, 2),
            conversions=total_conversions,
        ),
        campaigns=_sort_campaigns(summaries, sort),
    )


def format_json(report: Report) -> str:
    """Render the report as pretty-printed JSON."""
    return json.dumps(asdict(report), indent=2)


def _format_nullable(value: float | None, decimals: int) -> str:
    return "-" if value is None else f"{value:.{decimals}f}"


def format_table(report: Report) -> str:
    """Render the report as an aligned plain-text table."""
    headers = ["Campaign", "Clicks", "Cost ($)", "Conv", "CPC", "CVR", "CPA"]
    rows = [
        [
            c.campaign,
            str(c.clicks),
            f"{c.cost_usd:.2f}",
            str(c.conversions),
            _format_nullable(c.cpc, 4),
            _format_nullable(c.cvr, 4),
            _format_nullable(c.cpa, 2),
        ]
        for c in report.campaigns
    ]
    total_row = [
        "TOTAL",
        str(report.totals.clicks),
        f"{report.totals.cost_usd:.2f}",
        str(report.totals.conversions),
        "-",
        "-",
        "-",
    ]

    all_rows = [headers, *rows, total_row]
    widths = [max(len(row[col]) for row in all_rows) for col in range(len(headers))]

    def render_row(cells: Sequence[str]) -> str:
        return "  ".join(
            cell.ljust(widths[i]) if i == 0 else cell.rjust(widths[i])
            for i, cell in enumerate(cells)
        )

    separator = "  ".join("-" * w for w in widths)
    lines = [render_row(headers), separator]
    if not rows:
        lines.append("(no campaign data)")
    else:
        lines.extend(render_row(row) for row in rows)
    lines.append(separator)
    lines.append(render_row(total_row))
    lines.append(f"Rows processed: {report.rows_processed}, skipped: {report.rows_skipped}")
    return "\n".join(lines)
