"""Precise Decimal financial arithmetic helpers used across all financial intelligence modules."""
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any

ZERO = Decimal("0.00")
QUANT = Decimal("0.01")


def to_decimal(value: Any, default: Decimal = ZERO) -> Decimal:
    """Convert int/float/str/Decimal into a quantized 2-decimal Decimal without binary float drift."""
    if value is None or value == "":
        return default
    if isinstance(value, Decimal):
        return value.quantize(QUANT, rounding=ROUND_HALF_UP)
    try:
        # Clean currency symbols and Indian/Western commas if string
        raw = str(value).strip().replace(",", "").replace("₹", "").replace("$", "").replace("INR", "").strip()
        if not raw:
            return default
        return Decimal(raw).quantize(QUANT, rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        return default


def parse_strict_positive_decimal(value: Any) -> Decimal:
    """Parse strictly positive financial amount or raise ValueError."""
    raw = str(value).strip().replace(",", "").replace("₹", "").replace("$", "").strip()
    if not raw:
        raise ValueError("Amount is missing.")
    try:
        dec = Decimal(raw).quantize(QUANT, rounding=ROUND_HALF_UP)
    except InvalidOperation as exc:
        raise ValueError(f"Invalid numeric amount: {value!r}") from exc
    if dec <= ZERO:
        raise ValueError(f"Amount must be greater than zero (got {dec}).")
    return dec


def fmt_money(value: Decimal) -> str:
    return f"{to_decimal(value):.2f}"
