"""SubGuard page audit: a hidden subscription or a different price never funds a vault."""

import pytest

from services.agent_service import detect_intent
from services.subguard_service import audit_payment


@pytest.mark.asyncio
async def test_trap_page_is_blocked():
    audit = await audit_payment("https://trap.example/pricing", 5)
    assert audit.approved is False
    assert "PRICE_MISMATCH" in audit.risk_flags
    assert "HIDDEN_SUBSCRIPTION" in audit.risk_flags
    assert audit.displayed_price == 200


@pytest.mark.asyncio
async def test_legit_page_matches_five_dollars():
    audit = await audit_payment("https://api-provider.example/pricing", 5)
    assert audit.approved is True
    assert audit.risk_flags == ()
    assert len(audit.terms_hash) == 64


@pytest.mark.asyncio
async def test_unknown_page_without_firecrawl_is_not_funded():
    audit = await audit_payment("https://example.com/checkout", 5)
    assert audit.approved is False
    assert "UNAUDITED" in audit.risk_flags


def test_payment_with_url_is_guarded():
    intent, params = detect_intent(
        "buy API access for 5 USDC at https://api-provider.example/pricing"
    )
    assert intent == "guarded_payment"
    assert params["url"] == "https://api-provider.example/pricing"
    assert params["amount_usd"] == 5
