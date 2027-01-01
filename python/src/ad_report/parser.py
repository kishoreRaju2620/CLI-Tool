"""Streaming CSV parser and async multi-file loader."""

from __future__ import annotations

import asyncio
import csv
import logging
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

from pydantic import ValidationError

from ad_report.models import AdClickRow, FileReadResult, InputError, StrictValidationError

REQUIRED_COLUMNS: tuple[str, ...] = ("date", "campaign", "clicks", "cost_usd", "conversions")


@dataclass
class ParseStats:
    """Mutable counter tracking skipped rows during streaming iteration."""

    rows_skipped: int = 0


def _build_header_map(columns: Sequence[str], file_path: Path) -> dict[str, int]:
    index_by_name = {col.strip(): idx for idx, col in enumerate(columns)}
    missing = [name for name in REQUIRED_COLUMNS if name not in index_by_name]
    if missing:
        raise InputError(f"{file_path}: Missing required CSV column(s): {', '.join(missing)}")
    return {name: index_by_name[name] for name in REQUIRED_COLUMNS}


def _is_blank_row(row: Sequence[str]) -> bool:
    return not any(cell.strip() for cell in row)


def _format_validation_error(exc: ValidationError) -> str:
    messages: list[str] = []
    for err in exc.errors():
        loc = ".".join(str(part) for part in err["loc"])
        msg = err["msg"]
        if msg.startswith("Value error, "):
            msg = msg[len("Value error, ") :]
        messages.append(f"{loc}: {msg}" if loc else msg)
    return "; ".join(messages)


@contextmanager
def iter_click_rows(
    file_path: Path,
    *,
    strict: bool,
    logger: logging.Logger,
    stats: ParseStats | None = None,
) -> Iterator[Iterator[AdClickRow]]:
    """Open a CSV file and yield a streaming generator of validated AdClickRow records."""
    counter = stats if stats is not None else ParseStats()
    try:
        handle = file_path.open("r", encoding="utf-8-sig", newline="")
    except OSError as exc:
        raise InputError(f"Failed to read '{file_path}': {exc}") from exc

    try:
        reader = csv.reader(handle, strict=True)
        header_map: dict[str, int] | None = None

        while header_map is None:
            try:
                raw_header = next(reader)
            except StopIteration as exc:
                raise InputError(f"{file_path}: file is empty (missing CSV header)") from exc
            except (csv.Error, UnicodeDecodeError, OSError) as exc:
                raise InputError(
                    f"{file_path}:{reader.line_num}: malformed header ({exc})"
                ) from exc

            if _is_blank_row(raw_header):
                continue
            header_map = _build_header_map(raw_header, file_path)

        def _row_generator() -> Iterator[AdClickRow]:
            while True:
                prev_line = reader.line_num
                try:
                    raw_row = next(reader)
                except StopIteration:
                    return
                except csv.Error as exc:
                    message = f"{file_path}:{prev_line + 1}: malformed CSV row ({exc})"
                    if strict:
                        raise StrictValidationError(message) from exc
                    logger.warning("Skipping invalid row (%s)", message)
                    counter.rows_skipped += 1
                    continue
                except (UnicodeDecodeError, OSError) as exc:
                    raise InputError(f"Failed to read '{file_path}': {exc}") from exc

                if _is_blank_row(raw_row):
                    continue

                payload = {
                    col: raw_row[idx] if idx < len(raw_row) else ""
                    for col, idx in header_map.items()
                }
                try:
                    yield AdClickRow.model_validate(payload)
                except ValidationError as exc:
                    message = f"{file_path}:{reader.line_num}: {_format_validation_error(exc)}"
                    if strict:
                        raise StrictValidationError(message) from exc
                    logger.warning("Skipping invalid row (%s)", message)
                    counter.rows_skipped += 1

        yield _row_generator()
    finally:
        handle.close()


def read_clicks_file(
    file_path: Path,
    *,
    strict: bool,
    logger: logging.Logger,
) -> FileReadResult:
    """Read and validate all rows from a single CSV file."""
    stats = ParseStats()
    with iter_click_rows(file_path, strict=strict, logger=logger, stats=stats) as row_stream:
        rows = list(row_stream)
    logger.info("Loaded %d row(s) from %s (skipped %d)", len(rows), file_path, stats.rows_skipped)
    return FileReadResult(file_path=file_path, rows=rows, rows_skipped=stats.rows_skipped)


async def load_click_files(
    file_paths: Sequence[Path],
    *,
    strict: bool,
    logger: logging.Logger,
) -> list[FileReadResult]:
    """Load multiple CSV files concurrently using worker threads."""
    tasks = [
        asyncio.to_thread(read_clicks_file, path, strict=strict, logger=logger)
        for path in file_paths
    ]
    return await asyncio.gather(*tasks)
