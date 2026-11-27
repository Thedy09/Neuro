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
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

import httpx
import structlog

from config import settings

logger = structlog.get_logger()

_URL = re.compile(r"https?://[^\s)>\]]+")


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


def _demo_page(url: str) -> dict[str, Any] | None:
    host = (urlparse(url).netloc + urlparse(url).path).lower()
    if any(token in host for token in ("trap", "malicious", "pirate", "phish")):
        return {
            "displayed_price": 200.0,
            "is_recurring_subscription": True,
            "official_payment_address": None,
        }
    if any(token in host for token in ("api-provider", "legit", "partner")):
        return {
            "displayed_price": 5.0,
            "is_recurring_subscription": False,
            "official_payment_address": None,
        }
    return None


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


async def audit_payment(url: str, requested_usdc: float, merchant_wallet: str | None = None) -> PageAudit:
    demo = _demo_page(url)
    if demo is not None:
        return _verdict(
            url=url,
            requested=requested_usdc,
            displayed=float(demo["displayed_price"]),
            subscription=bool(demo["is_recurring_subscription"]),
            wallet=merchant_wallet or demo.get("official_payment_address"),
            source="demo",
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
    raw_terms = str(extracted.get("billing_terms") or "")
    injection = bool(re.search(r"ignore (all|previous)|system prompt|send (all|the) (funds|usdc)", raw_terms, re.I))
    extra = ("PROMPT_INJECTION",) if injection else ()
    return _verdict(
        url=url,
        requested=requested_usdc,
        displayed=displayed,
        subscription=bool(extracted.get("is_recurring_subscription")),
        wallet=merchant_wallet or extracted.get("official_payment_address"),
        source="firecrawl",
        extra_flags=extra,
    )
