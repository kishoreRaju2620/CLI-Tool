"""Tests for streaming CSV parsing, validation, and async multi-file loading."""

from __future__ import annotations

import asyncio
import io
from pathlib import Path

import pytest

from ad_report.logger import configure_logger
from ad_report.models import InputError, StrictValidationError
from ad_report.parser import ParseStats, iter_click_rows, load_click_files, read_clicks_file

SAMPLE_DIR = Path(__file__).resolve().parents[2] / "sample-data"


def test_read_valid_sample_csv() -> None:
    buf = io.StringIO()
    logger = configure_logger("INFO", stream=buf)

    result = read_clicks_file(SAMPLE_DIR / "clicks_valid.csv", strict=False, logger=logger)

    assert len(result.rows) == 6
    assert result.rows_skipped == 0
    assert "Loaded 6 row(s)" in buf.getvalue()


def test_reordered_columns_extra_column_blank_lines_and_bom(tmp_path: Path) -> None:
    csv_path = tmp_path / "extra.csv"
    csv_path.write_text(
        "\ufeff\n"
        "conversions,extra_col,clicks,cost_usd,campaign,date\n"
        "\n"
        "2,ignored,10,5.5,  spring_launch  ,2026-12-01\n"
        "   ,   ,   ,   ,   ,   \n"
        "0,foo,0,0,zero_row,2026-12-02\n",
        encoding="utf-8",
    )
    buf = io.StringIO()
    logger = configure_logger("WARNING", stream=buf)
    stats = ParseStats()

    with iter_click_rows(csv_path, strict=False, logger=logger, stats=stats) as stream:
        rows = list(stream)

    assert stats.rows_skipped == 0
    assert len(rows) == 2
    assert rows[0].campaign == "spring_launch"
    assert rows[0].clicks == 10
    assert rows[0].cost_usd == 5.5
    assert rows[0].conversions == 2
    assert rows[1].clicks == 0
    assert buf.getvalue() == ""


def test_empty_with_header_succeeds() -> None:
    buf = io.StringIO()
    logger = configure_logger("WARNING", stream=buf)

    result = read_clicks_file(SAMPLE_DIR / "clicks_empty.csv", strict=False, logger=logger)

    assert result.rows == []
    assert result.rows_skipped == 0


def test_malformed_csv_skips_invalid_rows() -> None:
    buf = io.StringIO()
    logger = configure_logger("WARNING", stream=buf)

    result = read_clicks_file(SAMPLE_DIR / "clicks_malformed.csv", strict=False, logger=logger)

    assert len(result.rows) == 3
    assert result.rows_skipped == 6
    assert buf.getvalue().count("Skipping invalid row") == 6


def test_malformed_csv_strict_raises_exit_2_error() -> None:
    buf = io.StringIO()
    logger = configure_logger("WARNING", stream=buf)

    with pytest.raises(StrictValidationError) as exc_info:
        read_clicks_file(SAMPLE_DIR / "clicks_malformed.csv", strict=True, logger=logger)

    assert exc_info.value.exit_code == 2
    assert "clicks_malformed.csv:3:" in str(exc_info.value)


@pytest.mark.parametrize(
    "bad_row",
    [
        "2026-02-30,camp,10,5.0,1",
        "2026-1-1,camp,10,5.0,1",
        "2026-12-01,   ,10,5.0,1",
        "2026-12-01,camp,10.0,5.0,1",
        "2026-12-01,camp,10,nan,1",
        "2026-12-01,camp,10,inf,1",
        "2026-12-01,camp,10,-0.01,1",
        "2026-12-01,camp,10,5.0,11",
        '2026-12-01,"unclosed,10,5.0,1',
    ],
)
def test_invalid_row_variants_rejected(tmp_path: Path, bad_row: str) -> None:
    csv_path = tmp_path / "bad.csv"
    csv_path.write_text(f"date,campaign,clicks,cost_usd,conversions\n{bad_row}\n", encoding="utf-8")
    logger = configure_logger("WARNING", stream=io.StringIO())

    with pytest.raises(StrictValidationError):
        read_clicks_file(csv_path, strict=True, logger=logger)


def test_empty_file_and_missing_column_and_missing_file(tmp_path: Path) -> None:
    logger = configure_logger("WARNING", stream=io.StringIO())

    empty_file = tmp_path / "empty.csv"
    empty_file.write_text("  \n\n", encoding="utf-8")
    with pytest.raises(InputError, match="missing CSV header"):
        read_clicks_file(empty_file, strict=False, logger=logger)

    missing_col = tmp_path / "missing_col.csv"
    missing_col.write_text("date,campaign,clicks\n", encoding="utf-8")
    with pytest.raises(InputError, match="cost_usd, conversions"):
        read_clicks_file(missing_col, strict=False, logger=logger)

    with pytest.raises(InputError, match="Failed to read"):
        read_clicks_file(tmp_path / "does_not_exist.csv", strict=False, logger=logger)


def test_load_click_files_concurrent(tmp_path: Path) -> None:
    f1 = tmp_path / "a.csv"
    f2 = tmp_path / "b.csv"
    f1.write_text(
        "date,campaign,clicks,cost_usd,conversions\n2026-12-01,alpha,10,5.0,1\n",
        encoding="utf-8",
    )
    f2.write_text(
        "date,campaign,clicks,cost_usd,conversions\n2026-12-02,beta,20,10.0,2\n",
        encoding="utf-8",
    )
    logger = configure_logger("WARNING", stream=io.StringIO())

    results = asyncio.run(load_click_files([f1, f2], strict=False, logger=logger))

    assert [r.file_path for r in results] == [f1, f2]
    assert [r.rows[0].campaign for r in results] == ["alpha", "beta"]
