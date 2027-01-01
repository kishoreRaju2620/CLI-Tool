"""Tests for aggregation, rounding, sorting, and JSON/table formatting."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from ad_report.models import AdClickRow, FileReadResult, SortField
from ad_report.report import build_report, format_json, format_table


def _row(
    campaign: str,
    clicks: int,
    cost_usd: float,
    conversions: int,
    date: str = "2026-12-01",
) -> AdClickRow:
    return AdClickRow(
        date=date,
        campaign=campaign,
        clicks=clicks,
        cost_usd=cost_usd,
        conversions=conversions,
    )


def test_build_report_metrics_and_rounding() -> None:
    results = [
        FileReadResult(
            file_path=Path("a.csv"),
            rows=[
                _row("spring_launch", 120, 60.25, 7),
                _row("spring_launch", 80, 40.25, 5),
                _row("zero_conv", 50, 12.5, 0),
                _row("zero_clicks", 0, 0.0, 0),
            ],
            rows_skipped=2,
        )
    ]

    report = build_report(results, "campaign")
    payload = json.loads(format_json(report))

    assert payload["rows_processed"] == 4
    assert payload["rows_skipped"] == 2
    assert payload["totals"] == {"clicks": 250, "cost_usd": 113.0, "conversions": 12}

    by_name = {item["campaign"]: item for item in payload["campaigns"]}
    assert by_name["spring_launch"] == {
        "campaign": "spring_launch",
        "clicks": 200,
        "cost_usd": 100.5,
        "conversions": 12,
        "cpc": 0.5025,
        "cvr": 0.06,
        "cpa": 8.38,
    }
    assert by_name["zero_conv"]["cpa"] is None
    assert by_name["zero_conv"]["cpc"] == 0.25
    assert by_name["zero_clicks"]["cpc"] is None
    assert by_name["zero_clicks"]["cvr"] is None
    assert by_name["zero_clicks"]["cpa"] is None


@pytest.mark.parametrize(
    ("sort_field", "expected_order"),
    [
        ("campaign", ["alpha", "beta", "gamma", "zero_a", "zero_b"]),
        ("clicks", ["alpha", "beta", "gamma", "zero_a", "zero_b"]),
        ("cost", ["gamma", "alpha", "beta", "zero_a", "zero_b"]),
        ("conversions", ["alpha", "beta", "gamma", "zero_a", "zero_b"]),
        ("cpa", ["gamma", "beta", "alpha", "zero_a", "zero_b"]),
    ],
)
def test_sort_orders_and_tie_breakers(sort_field: SortField, expected_order: list[str]) -> None:
    results = [
        FileReadResult(
            file_path=Path("a.csv"),
            rows=[
                _row("beta", 100, 50.0, 5),  # cpa 10.00
                _row("alpha", 100, 50.0, 10),  # cpa 5.00
                _row("gamma", 50, 100.0, 5),  # cpa 20.00
                _row("zero_b", 10, 5.0, 0),  # cpa None
                _row("zero_a", 10, 5.0, 0),  # cpa None
            ],
            rows_skipped=0,
        )
    ]

    report = build_report(results, sort_field)
    assert [c.campaign for c in report.campaigns] == expected_order


def test_format_table_with_rows_and_empty() -> None:
    non_empty = build_report(
        [FileReadResult(file_path=Path("a.csv"), rows=[_row("brand", 10, 5.0, 0)], rows_skipped=1)],
        "campaign",
    )
    table = format_table(non_empty)
    lines = table.splitlines()
    assert lines[0].startswith("Campaign")
    assert "brand" in lines[2]
    assert "0.5000" in lines[2]
    assert lines[2].rstrip().endswith("-")
    assert "TOTAL" in lines[4]
    assert lines[5] == "Rows processed: 1, skipped: 1"

    empty = build_report([], "campaign")
    empty_table = format_table(empty)
    assert "(no campaign data)" in empty_table
    assert "Rows processed: 0, skipped: 0" in empty_table
