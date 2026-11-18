"""Mandate policy: the agent refuses anything the spoken cap does not allow."""

import struct

import pytest

from services.mandate_service import (
    Mandate,
    decode_mandate,
    evaluate,
    parse_mandate_wish,
    parse_place_request,
)


def _mandate(**overrides) -> Mandate:
    base = dict(
        owner="Owner111111111111111111111111111111111111111",
        paused=False,
        stables_only=True,
        allow_jito=False,
        allow_kamino=True,
        max_per_action_usd=200,
        period_budget_usd=1000,
        spent_period_usd=0,
        period_started_at=1_000,
        expires_at=0,
        pro_expires_at=0,
        bump=255,
    )
    base.update(overrides)
    return Mandate(**base)


def test_missing_mandate_blocks_execution():
    decision = evaluate(
        None, kind="place", amount_usd=50, token="USDC", protocol="Kamino", now=2_000
    )
    assert decision.allowed is False
    assert decision.code == "mandate_required"


def test_cap_and_budget_and_stables():
    mandate = _mandate(spent_period_usd=900, period_started_at=2_000)
    over_cap = evaluate(
        mandate, kind="place", amount_usd=250, token="USDC", protocol="Kamino", now=2_100
    )
    assert over_cap.code == "cap"

    over_budget = evaluate(
        mandate, kind="place", amount_usd=150, token="USDC", protocol="Kamino", now=2_100
    )
    assert over_budget.code == "budget"

    # A new day resets the spend.
    fresh = evaluate(
        mandate, kind="place", amount_usd=150, token="USDC", protocol="Kamino", now=2_000 + 86_400
    )
    assert fresh.allowed is True

    eth = evaluate(
        mandate, kind="bridge", amount_usd=10, token="ETH", protocol=None, now=2_100
    )
    assert eth.code == "stables_only"

    jito = evaluate(
        mandate, kind="place", amount_usd=10, token="USDC", protocol="Jito", now=2_100
    )
    assert jito.code == "protocol_blocked"
    jito_allowed_but_stable = evaluate(
        _mandate(allow_jito=True),
        kind="place",
        amount_usd=10,
        token="USDC",
        protocol="Jito",
        now=2_100,
    )
    assert jito_allowed_but_stable.code == "stables_only"


def test_paused_and_expired():
    paused = evaluate(
        _mandate(paused=True),
        kind="place",
        amount_usd=10,
        token="USDC",
        protocol="Kamino",
        now=2_000,
    )
    assert paused.code == "paused"
    expired = evaluate(
        _mandate(expires_at=1_500),
        kind="bridge",
        amount_usd=10,
        token="USDC",
        protocol=None,
        now=2_000,
    )
    assert expired.code == "expired"


def test_decode_roundtrip():
    owner = bytes(range(32))
    packed = struct.pack(
        "<32s4B3Q3qB",
        owner,
        0,
        1,
        0,
        1,
        200,
        1000,
        40,
        1_700_000_000,
        0,
        1_800_000_000,
        7,
    )
    raw = b"\x00" * 8 + packed
    mandate = decode_mandate(raw)
    assert mandate.stables_only is True
    assert mandate.allow_jito is False
    assert mandate.allow_kamino is True
    assert mandate.max_per_action_usd == 200
    assert mandate.spent_period_usd == 40
    assert mandate.pro_expires_at == 1_800_000_000
    assert mandate.bump == 7
    assert mandate.pro_active(now=1_700_000_000) is True
    assert mandate.pro_active(now=1_800_000_001) is False


def test_parse_spoken_mandate():
    wish = parse_mandate_wish("Garde-moi en stablecoins, jamais plus de 200 dollars")
    assert wish["max_per_action_usd"] == 200
    assert wish["stables_only"] is True
    assert wish["allow_kamino"] is True
    assert wish["allow_jito"] is False

    amount, protocol = parse_place_request("place 80 USDC on kamino")
    assert amount == 80
    assert protocol == "Kamino"


@pytest.mark.parametrize(
    "message,intent",
    [
        ("place 50 usdc on kamino", "place"),
        ("Garde-moi en stablecoins, jamais plus de 200", "set_mandate"),
        ("pause the mandate", "pause_mandate"),
        ("what's the best yield?", "yield_analysis"),
    ],
)
def test_policy_intents_win(message, intent):
    from services.agent_service import detect_intent

    found, _ = detect_intent(message)
    assert found == intent
