"""Build an unsigned mainnet placement under a mandate.

Two executable legs, both returned as a base64 transaction the wallet signs:

- Kamino: USDC deposit into the public Earn vault via Kamino's transaction API.
- Jito: USDC to JitoSOL via Jupiter Swap v2 `/order`.

Neither path is custodial. If the upstream API does not return a transaction,
the quote is still reported and `executable` stays false.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import urlencode

import httpx
import structlog

from config import settings

logger = structlog.get_logger()

USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
JITOSOL_MINT = "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn"
# Kamino USDC Earn vault published in their deposit docs.
DEFAULT_KAMINO_USDC_VAULT = "HDsayqAsDWy3QvANGqh2yNraqcD8Fnjgh73Mhb3WRS5E"


class PlacementService:
    def __init__(self):
        self._client_factory = lambda: httpx.AsyncClient(timeout=12.0)

    async def build(
        self,
        *,
        wallet: str,
        protocol: str,
        amount_usd: int,
        apy: float | None,
    ) -> dict[str, Any]:
        name = protocol.lower()
        try:
            if name == "kamino":
                return await self._kamino(wallet, amount_usd, apy)
            if name == "jito":
                return await self._jito(wallet, amount_usd, apy)
        except httpx.HTTPError as exc:
            logger.warning("placement_upstream_failed", protocol=protocol, error=str(exc))
            return {
                "status": "error",
                "protocol": protocol,
                "message": f"{protocol} did not return a transaction: {exc}",
            }
        return {"status": "error", "protocol": protocol, "message": f"Unknown protocol {protocol}"}

    async def _kamino(self, wallet: str, amount_usd: int, apy: float | None) -> dict[str, Any]:
        vault = settings.KAMINO_USDC_VAULT.strip() or DEFAULT_KAMINO_USDC_VAULT
        payload = {"wallet": wallet, "kvault": vault, "amount": str(amount_usd)}
        async with self._client_factory() as client:
            response = await client.post(
                f"{settings.KAMINO_API_URL.rstrip('/')}/ktx/kvault/deposit",
                json=payload,
            )
        if response.status_code >= 400:
            return {
                "status": "error",
                "protocol": "Kamino",
                "message": response.text[:300],
            }
        body = response.json()
        transaction = body.get("transaction")
        return {
            "status": "ready" if transaction else "quoted",
            "protocol": "Kamino",
            "amount_usd": amount_usd,
            "apy": apy,
            "asset": "USDC",
            "network": "mainnet",
            "vault": vault,
            "transaction": transaction,
            "executable": bool(transaction),
        }

    async def _jito(self, wallet: str, amount_usd: int, apy: float | None) -> dict[str, Any]:
        # USDC has 6 decimals. The order buys JitoSOL, which is not a stablecoin.
        amount = str(amount_usd * 1_000_000)
        query = urlencode(
            {
                "inputMint": USDC_MINT,
                "outputMint": JITOSOL_MINT,
                "amount": amount,
                "taker": wallet,
                "slippageBps": "50",
            }
        )
        headers = {}
        if settings.JUPITER_API_KEY.strip():
            headers["x-api-key"] = settings.JUPITER_API_KEY.strip()
        async with self._client_factory() as client:
            response = await client.get(
                f"{settings.JUPITER_API_URL.rstrip('/')}/order?{query}",
                headers=headers,
            )
        if response.status_code >= 400:
            return {
                "status": "error",
                "protocol": "Jito",
                "message": response.text[:300],
            }
        body = response.json()
        transaction = body.get("transaction")
        out_amount = body.get("outAmount")
        return {
            "status": "ready" if transaction else "quoted",
            "protocol": "Jito",
            "amount_usd": amount_usd,
            "apy": apy,
            "asset": "USDC→JitoSOL",
            "network": "mainnet",
            "out_amount": out_amount,
            "transaction": transaction,
            "executable": bool(transaction),
            "request_id": body.get("requestId"),
        }


placement_service = PlacementService()
