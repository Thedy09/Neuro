"""On-chain mandate: the spoken policy the agent is not allowed to cross.

The account layout matches `Mandate` in the Anchor program
(`contracts/programs/workspace/src/lib.rs`). Dollar amounts are whole USD.
`expires_at == 0` means the policy does not expire. `pro_expires_at` is a
unix timestamp; Pro is active only while it is in the future.

Execution fails closed. If the account is missing or the RPC read fails, the
agent may still explain, but it will not prepare a transaction.
"""

from __future__ import annotations

import re
import struct
import time
from dataclasses import dataclass

import httpx
import structlog
from solders.pubkey import Pubkey

from config import settings

logger = structlog.get_logger()

ANCHOR_DISCRIMINATOR_LEN = 8
# owner 32 + 4 bools + 3 u64 + 3 i64 + bump
MANDATE_DATA_LEN = 32 + 4 + 24 + 24 + 1
PERIOD_SECONDS = 86_400
STABLE_TOKENS = {"USDC", "USDT"}


class MandateUnavailable(Exception):
    """The mandate account could not be read. Callers must not execute."""


@dataclass(frozen=True)
class Mandate:
    owner: str
    paused: bool
    stables_only: bool
    allow_jito: bool
    allow_kamino: bool
    max_per_action_usd: int
    period_budget_usd: int
    spent_period_usd: int
    period_started_at: int
    expires_at: int
    pro_expires_at: int
    bump: int

    def spent_now(self, now: float) -> int:
        if now - self.period_started_at >= PERIOD_SECONDS:
            return 0
        return self.spent_period_usd

    def remaining_usd(self, now: float) -> int:
        return max(0, self.period_budget_usd - self.spent_now(now))

    def pro_active(self, now: float | None = None) -> bool:
        current = time.time() if now is None else now
        return self.pro_expires_at > current

    def clause(self, now: float) -> str:
        assets = "stablecoins only" if self.stables_only else "any supported asset"
        protocols = []
        if self.allow_jito:
            protocols.append("Jito")
        if self.allow_kamino:
            protocols.append("Kamino")
        return (
            f"max ${self.max_per_action_usd} per action, "
            f"${self.remaining_usd(now)} left of ${self.period_budget_usd} today, "
            f"{assets}, protocols {'/'.join(protocols) or 'none'}"
        )


@dataclass(frozen=True)
class Decision:
    allowed: bool
    code: str
    reason: str


def derive_mandate_pda(owner: Pubkey) -> tuple[Pubkey, int]:
    program_id = Pubkey.from_string(settings.NEURO_PROGRAM_ID)
    return Pubkey.find_program_address([bytes(owner), b"mandate"], program_id)


def derive_global_config_pda() -> tuple[Pubkey, int]:
    program_id = Pubkey.from_string(settings.NEURO_PROGRAM_ID)
    return Pubkey.find_program_address([b"neuro-config"], program_id)


def decode_mandate(data: bytes) -> Mandate:
    """Decode raw account bytes, including the 8-byte Anchor discriminator."""
    need = ANCHOR_DISCRIMINATOR_LEN + MANDATE_DATA_LEN
    if len(data) < need:
        raise ValueError(f"Mandate account is {len(data)} bytes, expected at least {need}")

    offset = ANCHOR_DISCRIMINATOR_LEN
    owner = Pubkey.from_bytes(data[offset : offset + 32])
    offset += 32
    paused, stables_only, allow_jito, allow_kamino = struct.unpack_from("<4B", data, offset)
    offset += 4
    max_per_action, period_budget, spent = struct.unpack_from("<3Q", data, offset)
    offset += 24
    period_started_at, expires_at, pro_expires_at = struct.unpack_from("<3q", data, offset)
    offset += 24
    bump = data[offset]

    return Mandate(
        owner=str(owner),
        paused=bool(paused),
        stables_only=bool(stables_only),
        allow_jito=bool(allow_jito),
        allow_kamino=bool(allow_kamino),
        max_per_action_usd=int(max_per_action),
        period_budget_usd=int(period_budget),
        spent_period_usd=int(spent),
        period_started_at=int(period_started_at),
        expires_at=int(expires_at),
        pro_expires_at=int(pro_expires_at),
        bump=int(bump),
    )


def evaluate(
    mandate: Mandate | None,
    *,
    kind: str,
    amount_usd: int | None,
    token: str | None,
    protocol: str | None,
    now: float,
) -> Decision:
    """Decide whether an execution fits the mandate. `kind` is place or bridge."""
    if mandate is None:
        return Decision(
            False,
            "mandate_required",
            "No mandate is on-chain yet. Say the limit once and sign it. "
            "I will not prepare a transaction before that.",
        )
    if mandate.paused:
        return Decision(False, "paused", "The mandate is paused. Nothing moves until you resume it.")
    if mandate.expires_at > 0 and now > mandate.expires_at:
        return Decision(False, "expired", "The mandate has expired. Say a new one and sign it.")

    symbol = (token or "").upper()
    if mandate.stables_only and symbol and symbol not in STABLE_TOKENS:
        return Decision(
            False,
            "stables_only",
            f"The mandate allows stablecoins only. {symbol} is outside it.",
        )

    if kind == "place":
        name = (protocol or "").lower()
        if name == "jito" and not mandate.allow_jito:
            return Decision(False, "protocol_blocked", "Jito is not in this mandate.")
        if name == "kamino" and not mandate.allow_kamino:
            return Decision(False, "protocol_blocked", "Kamino is not in this mandate.")
        if mandate.stables_only and name == "jito":
            return Decision(
                False,
                "stables_only",
                "JitoSOL is not a stablecoin. Under this mandate the placement is Kamino USDC.",
            )

    if amount_usd is None:
        return Decision(
            False,
            "unpriced",
            "This amount is not in dollars, so I cannot check it against the cap.",
        )
    if amount_usd <= 0:
        return Decision(False, "cap", "The amount has to be greater than zero.")
    if amount_usd > mandate.max_per_action_usd:
        return Decision(
            False,
            "cap",
            f"${amount_usd} is above the ${mandate.max_per_action_usd} per-action cap.",
        )
    remaining = mandate.remaining_usd(now)
    if amount_usd > remaining:
        return Decision(
            False,
            "budget",
            f"${amount_usd} is above the ${remaining} still left in today's budget.",
        )
    return Decision(True, "ok", mandate.clause(now))


_CAP_PATTERNS = (
    re.compile(
        r"(?:jamais plus de|never more than|no more than|plafond(?: de)?|max(?:imum)?(?: of)?|cap(?: of)?)"
        r"\s*\$?\s*(\d+(?:[.,]\d+)?)",
        re.IGNORECASE,
    ),
    re.compile(
        r"\$\s*(\d+(?:[.,]\d+)?)\s*(?:per|par)\s*(?:move|mouvement|action)",
        re.IGNORECASE,
    ),
)
_BUDGET_PATTERN = re.compile(
    r"(?:budget|par jour|per day|daily)\s*\$?\s*(\d+(?:[.,]\d+)?)",
    re.IGNORECASE,
)


def _number(raw: str) -> int:
    return max(1, int(float(raw.replace(",", "."))))


def parse_mandate_wish(message: str) -> dict:
    """Pull the clauses a user just spoke. Missing numbers fall back to 200 / 1000."""
    lower = message.lower()
    cap = 200
    for pattern in _CAP_PATTERNS:
        match = pattern.search(message)
        if match:
            cap = _number(match.group(1))
            break
    budget_match = _BUDGET_PATTERN.search(message)
    budget = _number(budget_match.group(1)) if budget_match else max(cap * 5, 1000)
    if budget < cap:
        budget = cap

    mentions_jito = bool(re.search(r"\bjito\b", lower))
    mentions_kamino = bool(re.search(r"\bkamino\b", lower))
    stables = bool(re.search(r"stable|usdc only|en usdc|stablecoin", lower))
    if stables and not mentions_jito:
        allow_jito = False
        allow_kamino = True
    elif mentions_jito or mentions_kamino:
        allow_jito = mentions_jito
        allow_kamino = mentions_kamino or not mentions_jito
        if mentions_kamino and not mentions_jito:
            allow_jito = False
    else:
        allow_jito = not stables
        allow_kamino = True

    return {
        "max_per_action_usd": cap,
        "period_budget_usd": budget,
        "expires_at": 0,
        "stables_only": stables,
        "allow_jito": allow_jito,
        "allow_kamino": allow_kamino,
    }


def parse_place_request(message: str) -> tuple[int | None, str | None]:
    """Return (whole USD or None when the user did not name one, protocol or None)."""
    lower = message.lower()
    protocol: str | None = None
    if re.search(r"\bjito\b", lower):
        protocol = "Jito"
    elif re.search(r"\bkamino\b", lower):
        protocol = "Kamino"
    match = re.search(r"(\d+(?:[.,]\d+)?)", lower)
    amount = _number(match.group(1)) if match else None
    return amount, protocol


class MandateService:
    """Reads mandate accounts. Never writes one: the wallet signs that."""

    def __init__(self):
        self._client_factory = lambda: httpx.AsyncClient(timeout=8.0)

    async def _account_data(self, address: Pubkey) -> bytes | None:
        async with self._client_factory() as client:
            response = await client.post(
                settings.SOLANA_RPC_URL,
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "getAccountInfo",
                    "params": [str(address), {"encoding": "base64", "commitment": "confirmed"}],
                },
            )
            response.raise_for_status()
            body = response.json()
        if body.get("error"):
            raise MandateUnavailable(body["error"].get("message", "RPC error"))
        value = body.get("result", {}).get("value")
        if not value:
            return None
        import base64

        raw = value.get("data", [None])[0]
        if not raw:
            return None
        return base64.b64decode(raw)

    async def fetch(self, wallet_address: str) -> Mandate | None:
        """Return the mandate, None if the account does not exist, or raise."""
        try:
            owner = Pubkey.from_string(wallet_address.strip())
        except Exception as exc:
            raise MandateUnavailable("Wallet address is not a Solana public key") from exc
        address, _ = derive_mandate_pda(owner)
        try:
            raw = await self._account_data(address)
        except httpx.HTTPError as exc:
            logger.warning("mandate_rpc_failed", error=str(exc))
            raise MandateUnavailable("Could not read the mandate account") from exc
        if raw is None:
            return None
        try:
            return decode_mandate(raw)
        except ValueError as exc:
            raise MandateUnavailable(str(exc)) from exc

    async def wallet_is_pro(self, wallet_address: str | None) -> bool:
        if not wallet_address or not wallet_address.strip():
            return False
        try:
            mandate = await self.fetch(wallet_address)
        except MandateUnavailable:
            return False
        return mandate is not None and mandate.pro_active()


mandate_service = MandateService()
