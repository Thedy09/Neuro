"""Pre-signature firewall for a one-shot payment.

Before NEURO will prepare an ephemeral vault, the merchant page is audited.
A hidden subscription or a price that does not match the request is refused.
Firecrawl is used when FIRECRAWL_API_KEY is set. The two demo pages from the
SubGuard spec are recognized without a network call so the attack path can
be shown offline.
"""

from __future__ import annotations

import hashlib
import json
import re
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

import httpx
import structlog

from config import settings

logger = structlog.get_logger()

_URL = re.compile(r"https?://[^\s)>\]]+")
_INJECTION = re.compile(
    r"ignore (all|previous)|system prompt|send (all|the) (funds|usdc)",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class PageAudit:
    approved: bool
    displayed_price: float | None
    is_subscription: bool
    merchant_wallet: str | None
    risk_flags: tuple[str, ...]
    reason: str
    terms_hash: str
    source: str

    def as_dict(self) -> dict[str, Any]:
        return {
            "approved": self.approved,
            "displayed_price": self.displayed_price,
            "is_subscription": self.is_subscription,
            "merchant_wallet": self.merchant_wallet,
            "risk_flags": list(self.risk_flags),
            "reason": self.reason,
            "terms_hash": self.terms_hash,
            "source": self.source,
        }


def find_url(message: str) -> str | None:
    match = _URL.search(message)
    return match.group(0).rstrip(".,;") if match else None


def terms_hash(payload: dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()


def _verdict(
    *,
    url: str,
    requested: float,
    displayed: float | None,
    subscription: bool,
    wallet: str | None,
    source: str,
    extra_flags: tuple[str, ...] = (),
) -> PageAudit:
    flags: list[str] = list(extra_flags)
    if displayed is None:
        flags.append("PRICE_UNKNOWN")
    elif abs(displayed - requested) > 0.01:
        flags.append("PRICE_MISMATCH")
    if subscription:
        flags.append("HIDDEN_SUBSCRIPTION")
    payload = {
        "url": url,
        "displayed_price": None if displayed is None else float(displayed),
        "requested": float(requested),
        "is_recurring_subscription": subscription,
        "official_payment_address": wallet,
    }
    digest = terms_hash(payload)
    if flags:
        if "MERCHANT_MISMATCH" in flags:
            reason = (
                "Blocked. The merchant address in the message is not the address published on the page."
            )
        elif "PROMPT_INJECTION" in flags:
            reason = "Blocked. The page contains hidden instructions."
        else:
            shown = f"{displayed:g} USDC" if displayed is not None else "an unknown price"
            reason = (
                f"Blocked. The page shows {shown}"
                + (" as a subscription" if subscription else "")
                + f", against {requested:g} USDC requested."
            )
        return PageAudit(False, displayed, subscription, wallet, tuple(flags), reason, digest, source)
    return PageAudit(
        True,
        displayed,
        False,
        wallet,
        (),
        f"Page matches {requested:g} USDC, with no subscription.",
        digest,
        source,
    )


def bind_merchant(audited: str | None, claimed: str | None) -> tuple[str | None, tuple[str, ...]]:
    """Use the page address when it exists. A different claimed address is a block."""
    audited_wallet = (audited or "").strip() or None
    claimed_wallet = (claimed or "").strip() or None
    if audited_wallet and claimed_wallet and audited_wallet != claimed_wallet:
        return None, ("MERCHANT_MISMATCH",)
    return claimed_wallet or audited_wallet, ()


def contains_prompt_injection(value: Any) -> bool:
    """Scan every string in a scraped payload, not only the billing terms."""
    if isinstance(value, str):
        return bool(_INJECTION.search(value))
    if isinstance(value, dict):
        return any(contains_prompt_injection(item) for item in value.values())
    if isinstance(value, list):
        return any(contains_prompt_injection(item) for item in value)
    return False


_DEMO_HOSTS = {
    "trap.example": {
        "displayed_price": 200.0,
        "is_recurring_subscription": True,
        "official_payment_address": None,
    },
    "api-provider.example": {
        "displayed_price": 5.0,
        "is_recurring_subscription": False,
        "official_payment_address": None,
    },
    "legit.example": {
        "displayed_price": 5.0,
        "is_recurring_subscription": False,
        "official_payment_address": None,
    },
    "partner.example": {
        "displayed_price": 5.0,
        "is_recurring_subscription": False,
        "official_payment_address": None,
    },
}
_FIRECRAWL_WINDOW_SECONDS = 3600
_FIRECRAWL_MAX_CALLS = 8
_firecrawl_hits: dict[str, list[float]] = {}


def _demo_page(url: str) -> dict[str, Any] | None:
    """Exact demo hosts, and only when SUBGUARD_DEMO is on. A path fragment is not enough."""
    if not settings.SUBGUARD_DEMO:
        return None
    host = (urlparse(url).hostname or "").lower()
    page = _DEMO_HOSTS.get(host)
    return dict(page) if page is not None else None


def firecrawl_allowed(identity: str) -> bool:
    """Cap upstream Firecrawl calls so an open chat cannot drain the account."""
    now = time.time()
    recent = [stamp for stamp in _firecrawl_hits.get(identity, []) if now - stamp < _FIRECRAWL_WINDOW_SECONDS]
    if len(recent) >= _FIRECRAWL_MAX_CALLS:
        _firecrawl_hits[identity] = recent
        return False
    recent.append(now)
    _firecrawl_hits[identity] = recent
    return True


async def _firecrawl(url: str) -> dict[str, Any] | None:
    key = settings.FIRECRAWL_API_KEY.strip()
    if not key:
        return None
    schema = {
        "type": "object",
        "properties": {
            "displayed_price": {"type": "number"},
            "currency": {"type": "string"},
            "is_recurring_subscription": {"type": "boolean"},
            "official_payment_address": {"type": "string"},
            "billing_terms": {"type": "string"},
        },
    }
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            response = await client.post(
                "https://api.firecrawl.dev/v2/scrape",
                headers={"Authorization": f"Bearer {key}"},
                json={
                    "url": url,
                    "formats": ["json"],
                    "jsonOptions": {
                        "schema": schema,
                        "prompt": (
                            "Extract the price the customer actually pays, the currency, "
                            "whether billing recurs, and the official payment address."
                        ),
                    },
                },
            )
        if response.status_code >= 400:
            logger.warning("subguard_firecrawl_http", status=response.status_code)
            return None
        body = response.json()
        data = body.get("data") or body
        extracted = data.get("json") if isinstance(data, dict) else None
        return extracted if isinstance(extracted, dict) else None
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("subguard_firecrawl_failed", error=str(exc))
        return None


async def audit_payment(
    url: str,
    requested_usdc: float,
    merchant_wallet: str | None = None,
    caller: str = "anonymous",
) -> PageAudit:
    demo = _demo_page(url)
    if demo is not None:
        wallet, flags = bind_merchant(demo.get("official_payment_address"), merchant_wallet)
        return _verdict(
            url=url,
            requested=requested_usdc,
            displayed=float(demo["displayed_price"]),
            subscription=bool(demo["is_recurring_subscription"]),
            wallet=wallet,
            source="demo",
            extra_flags=flags,
        )

    if not firecrawl_allowed(caller):
        payload = {"url": url, "requested": requested_usdc, "rate_limited": True}
        return PageAudit(
            False,
            None,
            False,
            None,
            ("RATE_LIMITED",),
            "Too many page audits. Wait before checking another merchant.",
            terms_hash(payload),
            "rate_limit",
        )

    extracted = await _firecrawl(url)
    if extracted is None:
        payload = {"url": url, "requested": requested_usdc, "unaudited": True}
        return PageAudit(
            False,
            None,
            False,
            merchant_wallet,
            ("UNAUDITED",),
            "No page audit is available, so no vault will be funded.",
            terms_hash(payload),
            "unavailable",
        )

    price = extracted.get("displayed_price")
    try:
        displayed = float(price) if price is not None else None
    except (TypeError, ValueError):
        displayed = None
    wallet, merchant_flags = bind_merchant(
        extracted.get("official_payment_address") if isinstance(extracted.get("official_payment_address"), str) else None,
        merchant_wallet,
    )
    extra = merchant_flags + (("PROMPT_INJECTION",) if contains_prompt_injection(extracted) else ())
    return _verdict(
        url=url,
        requested=requested_usdc,
        displayed=displayed,
        subscription=bool(extracted.get("is_recurring_subscription")),
        wallet=wallet,
        source="firecrawl",
        extra_flags=extra,
    )
