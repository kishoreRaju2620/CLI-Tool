"""Domain models, validation schemas, and exception hierarchy."""

from __future__ import annotations

import datetime
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

OutputFormat = Literal["table", "json"]
SortField = Literal["campaign", "clicks", "cost", "conversions", "cpa"]
LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR"]

_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_NON_NEG_INT_RE = re.compile(r"^\d+$")


class AdReportError(Exception):
    """Base error for all expected CLI failures."""

    exit_code: int = 1


class ConfigError(AdReportError):
    """CLI argument, environment variable, or config validation failure."""

    exit_code = 1


class InputError(AdReportError):
    """File I/O, encoding, or missing/malformed CSV header failure."""

    exit_code = 1


class StrictValidationError(AdReportError):
    """Row validation failure encountered in --strict mode."""

    exit_code = 2


class AdClickRow(BaseModel):
    """Validated CSV row representing ad-click metrics for a campaign and date."""

    model_config = ConfigDict(frozen=True, str_strip_whitespace=True)

    date: str
    campaign: str = Field(min_length=1)
    clicks: int = Field(ge=0)
    cost_usd: float = Field(ge=0.0, allow_inf_nan=False)
    conversions: int = Field(ge=0)

    @field_validator("date")
    @classmethod
    def _validate_date(cls, value: str) -> str:
        if not _ISO_DATE_RE.fullmatch(value):
            raise ValueError(f"invalid date '{value}' (expected YYYY-MM-DD)")
        try:
            datetime.date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError(f"invalid date '{value}' (expected YYYY-MM-DD)") from exc
        return value

    @field_validator("clicks", "conversions", mode="before")
    @classmethod
    def _validate_non_neg_int(cls, value: Any) -> int:
        if isinstance(value, bool):
            raise ValueError("must be a non-negative integer")
        if isinstance(value, str):
            stripped = value.strip()
            if not _NON_NEG_INT_RE.fullmatch(stripped):
                raise ValueError(f"must be a non-negative integer, got '{stripped}'")
            return int(stripped)
        if isinstance(value, int):
            return value
        raise ValueError(f"must be a non-negative integer, got '{value}'")

    @field_validator("cost_usd", mode="before")
    @classmethod
    def _validate_cost(cls, value: Any) -> float:
        if isinstance(value, bool):
            raise ValueError("must be a non-negative finite number")
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                raise ValueError("must not be empty")
            return float(stripped)
        if isinstance(value, int | float):
            return float(value)
        raise ValueError(f"must be a non-negative finite number, got '{value}'")

    @model_validator(mode="after")
    def _check_conversions_within_clicks(self) -> AdClickRow:
        if self.conversions > self.clicks:
            raise ValueError(
                f"conversions ({self.conversions}) cannot exceed clicks ({self.clicks})"
            )
        return self


class CliConfig(BaseModel):
    """Validated runtime configuration resolved from CLI args and environment."""

    model_config = ConfigDict(frozen=True)

    files: tuple[Path, ...] = Field(min_length=1)
    format: OutputFormat = "table"
    sort: SortField = "campaign"
    strict: bool = False
    log_level: LogLevel = "WARNING"


@dataclass(frozen=True)
class FileReadResult:
    """Validated rows and skip count read from a single CSV file."""

    file_path: Path
    rows: list[AdClickRow]
    rows_skipped: int


@dataclass(frozen=True)
class CampaignSummary:
    """Aggregated metrics for one campaign."""

    campaign: str
    clicks: int
    cost_usd: float
    conversions: int
    cpc: float | None
    cvr: float | None
    cpa: float | None


@dataclass(frozen=True)
class ReportTotals:
    """Aggregate totals across all processed rows."""

    clicks: int
    cost_usd: float
    conversions: int


@dataclass(frozen=True)
class Report:
    """Complete aggregated report ready for formatting."""

    rows_processed: int
    rows_skipped: int
    totals: ReportTotals
    campaigns: list[CampaignSummary]
