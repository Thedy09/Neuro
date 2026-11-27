"""
NEURO Backend — AI Agent Service
Hybrid agent: deterministic DeFi tool execution (live yield data + LI.FI bridging)
with an optional LLM layer (see `llm_service`) for intent classification and
natural-language replies. Falls back to keyword routing + templates when no LLM
key is configured. Browser-side ElevenLabs voice uses `ElevenLabsService`
separately from `/chat`.
"""

import re
import uuid
import structlog
from typing import Any

from services.defi_data_service import defi_data_service
from services.lifi_service import lifi_service
from services.llm_service import llm_service
from services.mandate_service import (
    MandateUnavailable,
    evaluate,
    mandate_service,
    parse_mandate_wish,
    parse_place_request,
)
from services.placement_service import placement_service
from services.subguard_service import audit_payment, find_url
from services.wallet_proof import verify_wallet_proof
from config import settings

logger = structlog.get_logger()


# ─── Agent Tools ──────────────────────────────────────────────────────────────

async def get_yield_analysis(risk_tolerance: int = 50) -> dict:
    """Analyze yield opportunities across Solana DeFi protocols.

    Pulls live APY / TVL from each protocol's public API (with a cached static
    fallback per protocol), then filters and ranks by risk-adjusted APY.
    """
    logger.info("tool_get_yield_analysis", risk_tolerance=risk_tolerance)

    protocols = await defi_data_service.get_protocols()

    filtered = []
    for p in protocols:
        if risk_tolerance < 30 and p["risk_level"] != "Low":
            continue
        if risk_tolerance < 60 and p["risk_level"] == "High":
            continue
        filtered.append(p)

    # Sort by risk-adjusted APY
    filtered.sort(key=lambda x: x["apy"] / max(x["risk_score"], 1), reverse=True)

    recommended = filtered[0] if filtered else protocols[0]
    data_freshness = "live" if any(p.get("source") == "live" for p in protocols) else "fallback"

    return {
        "protocols": filtered,
        "recommended": {
            "protocol": recommended["protocol"],
            "apy": recommended["apy"],
            "risk_level": recommended["risk_level"],
            "liquidity_score": recommended["liquidity_score"],
            "reason": recommended["recommendation"],
        },
        "risk_tolerance_used": risk_tolerance,
        "data_freshness": data_freshness,
    }


async def execute_cross_chain_move(
    source_chain: str,
    token: str,
    amount: str,
    destination_strategy: str = "vault",
) -> dict:
    """Bridge assets from another chain to Solana and prepare vault deposit."""
    logger.info(
        "tool_execute_cross_chain_move",
        source=source_chain,
        token=token,
        amount=amount,
        strategy=destination_strategy,
    )

    try:
        route = await lifi_service.get_best_route(
            from_chain=source_chain,
            from_token=token,
            amount=amount,
            destination_token="USDC",
        )

        return {
            "status": "route_found",
            "bridge_route": route,
            "destination_strategy": destination_strategy,
            "next_step": "Sign transaction in wallet to execute bridge",
        }
    except ValueError as e:
        return {"status": "error", "message": str(e)}
    except Exception as e:
        logger.error("cross_chain_move_failed", error=str(e))
        return {"status": "error", "message": f"Failed to fetch route: {str(e)}"}


async def get_portfolio_risk(wallet_address: str | None = None) -> dict:
    """Analyze portfolio risk metrics. Reads on-chain vault data when available."""
    logger.info("tool_get_portfolio_risk", wallet=wallet_address)

    # Try to fetch real vault risk score if wallet is provided
    risk_score = 50  # default
    if wallet_address:
        try:
            import httpx
            from solders.pubkey import Pubkey

            owner = Pubkey.from_string(wallet_address)
            program_id = Pubkey.from_string(settings.NEURO_PROGRAM_ID)
            vault_address, _ = Pubkey.find_program_address(
                [bytes(owner), b"vault"], program_id
            )

            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.post(
                    settings.SOLANA_RPC_URL,
                    json={
                        "jsonrpc": "2.0", "id": 1,
                        "method": "getAccountInfo",
                        "params": [str(vault_address), {"encoding": "base64", "commitment": "confirmed"}],
                    },
                )
                result = resp.json().get("result", {}).get("value")
                if result:
                    import base64
                    data = base64.b64decode(result["data"][0])
                    # Skip 8-byte discriminator + 32-byte owner → risk_tolerance_score is at offset 40
                    if len(data) >= 41:
                        risk_score = data[40]
                        logger.info("vault_risk_read_onchain", risk_score=risk_score)
        except Exception as e:
            logger.warning("vault_risk_fetch_fallback", error=str(e))

    # Determine rating from on-chain score
    if risk_score <= 25:
        rating = "Conservative"
    elif risk_score <= 50:
        rating = "Moderate"
    elif risk_score <= 75:
        rating = "Growth"
    else:
        rating = "Aggressive"

    return {
        "risk_score": risk_score,
        "rating": rating,
        "metrics": {
            "stablecoin_exposure": {
                "value": max(20, 90 - risk_score),
                "unit": "%",
                "status": "healthy" if risk_score < 60 else "moderate",
                "description": "Stablecoin allocation relative to portfolio",
            },
            "chain_concentration": {
                "value": 85,
                "unit": "%",
                "primary_chain": "Solana",
                "status": "moderate",
                "description": "Consider diversifying across chains",
            },
            "protocol_exposure": {
                "protocols": 3,
                "status": "good",
                "description": "Diversified across multiple protocols",
            },
            "estimated_volatility": {
                "level": "Low" if risk_score < 30 else "Low-Medium" if risk_score < 60 else "Medium-High",
                "daily_var_95": f"{0.5 + risk_score * 0.03:.1f}%",
                "description": f"Expected daily loss under {0.5 + risk_score * 0.03:.1f}% at 95% confidence",
            },
        },
        "recommendations": [
            "Consider adding a small SOL staking position for yield diversification",
            "Chain concentration is moderate — bridging 10-15% to Ethereum could improve resilience",
        ] if risk_score < 50 else [
            "Your risk tolerance is elevated — consider increasing stablecoin allocation",
            "Monitor impermanent loss on LP positions closely",
        ],
    }


# ─── Tool Registry ────────────────────────────────────────────────────────────

TOOLS = {
    "get_yield_analysis": get_yield_analysis,
    "execute_cross_chain_move": execute_cross_chain_move,
    "get_portfolio_risk": get_portfolio_risk,
}


# ─── Intent Detection ───────────────────────────────────────────────────────────

_TOKEN_DECIMALS = {"USDC": 6, "USDT": 6, "ETH": 18, "SOL": 9}


def _detect_bridge_token(message: str) -> str:
    lower = message.lower()
    if re.search(r"\b(eth|ethereum)\b", lower):
        return "ETH"
    if re.search(r"\bsol\b", lower):
        return "SOL"
    if re.search(r"\busdt\b", lower):
        return "USDT"
    return "USDC"


def _parse_human_amount_from_message(message: str, default_human: float = 300.0) -> float:
    """Best-effort extract a transfer amount from user text (human units, e.g. 300 USDC)."""
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*(?:\$|usd|usdc|usdt|sol|eth)?", message.lower())
    if not m:
        return default_human
    raw = m.group(1).replace(",", ".")
    try:
        val = float(raw)
    except ValueError:
        return default_human
    return val if val > 0 else default_human


def _human_to_smallest_unit(amount_human: float, token: str) -> str:
    decimals = _TOKEN_DECIMALS.get(token.upper(), 6)
    return str(int(round(amount_human * (10**decimals))))


def detect_intent(message: str) -> tuple[str, dict[str, Any]]:
    """Simple intent detection from natural language."""
    lower = message.lower()

    if find_url(message) and any(
        w in lower for w in ["acheter", "buy", "paiement", "payment", "subguard", "pay "]
    ):
        amount, _ = parse_place_request(message)
        url = find_url(message) or ""
        merchant = None
        for candidate in re.findall(r"\b[1-9A-HJ-NP-Za-km-z]{32,44}\b", message):
            if candidate not in url:
                merchant = candidate
                break
        return "guarded_payment", {
            "url": url,
            "amount_usd": amount if amount is not None else 5,
            "merchant_wallet": merchant,
        }

    if any(w in lower for w in ["pause the mandate", "pause mandate", "arrête", "arrete", "revoke mandate"]):
        return "pause_mandate", {"paused": True}
    if any(w in lower for w in ["resume the mandate", "unpause", "reprends le mandat"]):
        return "pause_mandate", {"paused": False}

    if any(
        w in lower
        for w in [
            "mandate",
            "mandat",
            "plafond",
            "jamais plus",
            "never more",
            "no more than",
            "garde-moi",
            "garde moi",
            "allowance",
        ]
    ):
        return "set_mandate", parse_mandate_wish(message)

    if any(w in lower for w in ["place", "deposit", "dépose", "depose", "stake", "mets "]):
        amount, protocol = parse_place_request(message)
        return "place", {"amount_usd": amount, "protocol": protocol}

    if any(w in lower for w in ["bridge", "move", "transfer", "send"]):
        params: dict[str, Any] = {}
        params["source_chain"] = "BASE"

        _bridge_chain_patterns: list[tuple[re.Pattern[str], str]] = [
            (re.compile(r"\bbase\b"), "BASE"),
            (re.compile(r"\b(arbitrum|arb)\b"), "ARB"),
            (re.compile(r"\b(polygon|matic)\b"), "POL"),
            (re.compile(r"\b(bsc|bnb\s+chain)\b"), "BSC"),
            (re.compile(r"\bethereum\b"), "ETH"),
            (re.compile(r"\beth\b"), "ETH"),
        ]
        for pattern, cid in _bridge_chain_patterns:
            if pattern.search(lower):
                params["source_chain"] = cid
                break

        token = _detect_bridge_token(message)
        amount_human = _parse_human_amount_from_message(message, default_human=300.0)
        params["token"] = token
        params["amount_smallest_unit"] = _human_to_smallest_unit(amount_human, token)

        return "cross_chain_move", params

    if any(w in lower for w in ["yield", "apy", "earn", "optimize", "stake"]):
        return "yield_analysis", {}

    if any(w in lower for w in ["risk", "portfolio", "analyze", "score", "exposure"]):
        return "portfolio_risk", {}

    return "general", {}


# ─── Response Templates ───────────────────────────────────────────────────────

def format_yield_response(data: dict) -> str:
    """Format yield analysis into natural language."""
    rec = data["recommended"]
    protocols = data["protocols"]

    lines = ["Based on your risk profile, here are the top opportunities:\n"]
    for i, p in enumerate(protocols[:3], 1):
        lines.append(f"{i}. **{p['protocol']} {p['type']}** — {p['apy']}% APY, {p['risk_level']} risk")

    lines.append(f"\n**Recommendation:** {rec['protocol']} at {rec['apy']}% APY. {rec['reason']}")
    return "\n".join(lines)


def format_bridge_response(data: dict) -> str:
    """Format bridge route into natural language."""
    if data["status"] == "error":
        return f"I couldn't find a route: {data['message']}"

    route = data["bridge_route"]
    return (
        f"I found the optimal route via LI.FI. Bridging {route['from_token']} from {route['from_chain']} "
        f"to Solana through {route['bridge_name']}. Estimated arrival: ~{route['estimated_time_seconds']}s. "
        f"Gas cost: ${route['estimated_gas']}. Shall I proceed?"
    )


def _stringify(data: dict) -> dict[str, str]:
    """Action cards render string fields. Drop empty values, keep the signed payload."""
    rendered: dict[str, str] = {}
    for key, value in data.items():
        if value is None or value == "":
            continue
        rendered[key] = str(value).lower() if isinstance(value, bool) else str(value)
    return rendered


def _usd_from_bridge(params: dict[str, Any]) -> tuple[str, int | None]:
    token = str(params.get("token") or "USDC").upper()
    smallest = params.get("amount_smallest_unit")
    if token in {"USDC", "USDT"} and smallest is not None:
        try:
            return token, int(int(smallest) / 1_000_000)
        except (TypeError, ValueError):
            return token, None
    return token, None


def format_risk_response(data: dict) -> str:
    """Format risk analysis into natural language."""
    m = data["metrics"]
    lines = [
        "Your portfolio risk analysis:\n",
        f"- **Stablecoin exposure:** {m['stablecoin_exposure']['value']}% ({m['stablecoin_exposure']['status']})",
        f"- **Chain concentration:** {m['chain_concentration']['value']}% {m['chain_concentration']['primary_chain']} ({m['chain_concentration']['status']})",
        f"- **Protocol diversification:** {m['protocol_exposure']['protocols']} protocols ({m['protocol_exposure']['status']})",
        f"- **Estimated volatility:** {m['estimated_volatility']['level']}",
        f"\nOverall risk score: **{data['risk_score']}/100** — {data['rating']} profile.",
    ]
    return "\n".join(lines)


# ─── Agent Class ──────────────────────────────────────────────────────────────

class NeuroAgent:
    """Keyword routing + fixed finance templates; delegates bridging quotes to LI.FI."""

    SYSTEM_PROMPT = (
        "You are NEURO, an AI private banker for crypto natives. "
        "You are intelligent, futuristic, calm, concise, and trustworthy. "
        "You help users bridge assets across chains to Solana, analyze yield "
        "opportunities, manage vault risk scores, and optimize their DeFi portfolio. "
        "Always be precise with numbers and transparent about risks."
    )

    def __init__(self):
        self._sessions: dict[str, list[dict]] = {}

    async def _resolve_intent(self, message: str) -> tuple[str, dict[str, Any]]:
        """LLM-first intent resolution with a deterministic keyword fallback.

        When an LLM is configured it classifies the intent and extracts params;
        anything missing (or a disabled/failed LLM) falls back to the regex
        router so DeFi actions stay reliable.
        """
        keyword_intent, keyword_params = detect_intent(message)

        # Policy verbs stay on the deterministic parser. An LLM must not
        # downgrade "place" or "mandate" into a yield brochure.
        if keyword_intent in {"set_mandate", "pause_mandate", "place", "guarded_payment"}:
            return keyword_intent, keyword_params

        llm_result = await llm_service.classify_intent(message)
        if not llm_result:
            return keyword_intent, keyword_params

        intent = llm_result.get("intent", keyword_intent)

        # For bridges, normalise the LLM's human-readable params into the same
        # shape the keyword router produces (smallest-unit amount, etc.).
        if intent == "cross_chain_move":
            token = str(llm_result.get("token") or keyword_params.get("token") or "USDC").upper()
            source = str(
                llm_result.get("source_chain") or keyword_params.get("source_chain") or "BASE"
            ).upper()
            amount_human = llm_result.get("amount_human")
            if isinstance(amount_human, (int, float)) and amount_human > 0:
                amount = _human_to_smallest_unit(float(amount_human), token)
            else:
                amount = keyword_params.get("amount_smallest_unit") or _human_to_smallest_unit(
                    300.0, token
                )
            return intent, {
                "source_chain": source,
                "token": token,
                "amount_smallest_unit": amount,
            }

        return intent, keyword_params if intent == keyword_intent else {}

    async def process_message(
        self,
        message: str,
        wallet_address: str | None = None,
        session_id: str | None = None,
        wallet_verified: bool = False,
    ) -> dict:
        """Process a user message and return AI response with optional actions."""
        sid = session_id or str(uuid.uuid4())

        if sid not in self._sessions:
            self._sessions[sid] = []

        self._sessions[sid].append({"role": "user", "content": message})

        # Resolve intent (LLM-first, keyword fallback)
        intent, params = await self._resolve_intent(message)
        logger.info(
            "agent_intent_detected", intent=intent, session=sid, llm=llm_service.is_enabled
        )

        response_text = ""
        action = None
        tool_data: dict | None = None
        spoken: str | None = None

        if intent == "set_mandate":
            response_text = (
                "This is the mandate I will enforce, and only you can write it.\n\n"
                f"- **Per action:** ${params['max_per_action_usd']}\n"
                f"- **Today's budget:** ${params['period_budget_usd']}\n"
                f"- **Assets:** {'stablecoins only' if params['stables_only'] else 'USDC, and JitoSOL when Jito is allowed'}\n"
                f"- **Protocols:** "
                f"{'Kamino' if params['allow_kamino'] else ''}"
                f"{' / ' if params['allow_kamino'] and params['allow_jito'] else ''}"
                f"{'Jito' if params['allow_jito'] else ''}\n\n"
                "Sign once. After that I prepare a transaction only inside these numbers."
            )
            spoken = (
                f"Mandate ready. {params['max_per_action_usd']} dollars per action, "
                f"{params['period_budget_usd']} dollars today. Sign it to make it binding."
            )
            action = {"type": "mandate", "data": _stringify(params)}

        elif intent == "pause_mandate":
            paused = bool(params.get("paused", True))
            response_text = (
                "Say the word and sign: the mandate pauses. I will not prepare anything until you resume it."
                if paused
                else "Sign to resume the mandate. The same caps stay in force."
            )
            spoken = "Sign to pause the mandate." if paused else "Sign to resume the mandate."
            action = {"type": "pause", "data": _stringify({"paused": paused})}

        elif intent == "guarded_payment":
            response_text, spoken, action, tool_data = await self._guarded_payment(
                wallet_address, params, wallet_verified
            )

        elif intent == "place":
            response_text, spoken, action, tool_data = await self._place(
                message, wallet_address, params, wallet_verified
            )

        elif intent == "yield_analysis":
            # Use wallet-specific risk tolerance if available, otherwise default to 50
            risk = params.get("risk_tolerance", 50)
            data = await get_yield_analysis(risk_tolerance=risk)
            tool_data = data
            response_text = format_yield_response(data)
            action = {
                "type": "yield",
                "data": {
                    "recommended": data["recommended"]["protocol"],
                    "apy": f"{data['recommended']['apy']}%",
                    "risk": data["recommended"]["risk_level"],
                    "liquidity": f"{data['recommended']['liquidity_score']}%",
                },
            }

        elif intent == "cross_chain_move":
            source = params.get("source_chain", "BASE")
            token = params.get("token", "USDC")
            amount = params.get("amount_smallest_unit") or _human_to_smallest_unit(300.0, "USDC")
            data = await execute_cross_chain_move(
                source_chain=source,
                token=token,
                amount=amount,
                destination_strategy="vault",
            )
            tool_data = data
            response_text = format_bridge_response(data)
            if data["status"] == "route_found":
                route = data["bridge_route"]
                token, amount_usd = _usd_from_bridge(params)
                guard = await self._guard(
                    wallet_address,
                    kind="bridge",
                    amount_usd=amount_usd,
                    token=token,
                    protocol=None,
                    wallet_verified=wallet_verified,
                )
                if guard is not None:
                    response_text = guard["response"]
                    spoken = guard["spoken"]
                    action = guard["action"]
                    tool_data = {**data, "mandate": guard["decision"]}
                else:
                    action = {
                        "type": "bridge",
                        "data": {
                            "from": route["from_chain"],
                            "to": "Solana",
                            "amount": f"{route['from_amount']} {route['from_token']}",
                            "to_amount": route.get("to_amount"),
                            "route": route["bridge_name"],
                            "gas": f"${route['estimated_gas']}",
                            "eta": f"~{route['estimated_time_seconds']}s",
                            "route_id": route.get("route_id"),
                            "transaction_request": route.get("transaction_request"),
                            "executable": route.get("transaction_request") is not None,
                            "clause": "inside mandate",
                        },
                    }

        elif intent == "portfolio_risk":
            data = await get_portfolio_risk(wallet_address=wallet_address)
            tool_data = data
            response_text = format_risk_response(data)
            action = {
                "type": "risk",
                "data": {
                    "score": f"{data['risk_score']}/100",
                    "stablecoin": f"{data['metrics']['stablecoin_exposure']['value']}%",
                    "volatility": data["metrics"]["estimated_volatility"]["level"],
                    "status": data["rating"],
                },
            }

        else:
            response_text = (
                "I can help you with:\n\n"
                "- **Bridge assets** — Move tokens from any chain to Solana\n"
                "- **Yield analysis** — Find the best APY for your risk profile\n"
                "- **Risk assessment** — Analyze your portfolio exposure\n"
                "- **Mandate** — Say a cap once, then I can only prepare what fits\n"
                "- **Place** — Deposit USDC into Kamino, or buy JitoSOL, inside that cap\n"
                "- **Guarded payment** — Audit a merchant page, then fund a one-shot vault\n\n"
                "Just tell me what you'd like to do."
            )
            spoken = (
                "I can set a mandate, place USDC inside it, bridge to Solana, or read your risk."
            )

        # Upgrade the templated reply to a natural-language one when an LLM is
        # configured. Falls back silently to the template on any failure.
        protected = action is not None and action.get("type") in {"denied", "mandate", "pause", "subguard"}
        if tool_data is not None and llm_service.is_enabled and not protected:
            composed = await llm_service.compose_reply(message, intent, tool_data)
            if composed:
                response_text = composed

        self._sessions[sid].append({"role": "assistant", "content": response_text})

        if spoken is None:
            spoken = response_text

        return {
            "response": response_text,
            "spoken": spoken,
            "intent": intent,
            "action": action,
            "session_id": sid,
        }

    async def _guard(
        self,
        wallet_address: str | None,
        *,
        kind: str,
        amount_usd: int | None,
        token: str | None,
        protocol: str | None,
        wallet_verified: bool = False,
    ) -> dict | None:
        """None when the execution is allowed. Otherwise a refusal payload."""
        import time

        if wallet_address and not wallet_verified:
            reason = "Sign with the wallet that owns the mandate. An unsigned address is not accepted."
            return {
                "response": reason,
                "spoken": reason,
                "decision": "wallet_unverified",
                "action": {"type": "denied", "data": _stringify({"reason": reason})},
            }
        if not wallet_address:
            reason = "Connect the wallet that owns the mandate. I will not prepare this without it."
            return {
                "response": reason,
                "spoken": reason,
                "decision": "wallet_required",
                "action": {"type": "denied", "data": _stringify({"reason": reason})},
            }
        try:
            mandate = await mandate_service.fetch(wallet_address)
        except MandateUnavailable as exc:
            reason = f"I could not read the mandate, so I prepared nothing. {exc}"
            return {
                "response": reason,
                "spoken": "I could not read the mandate, so I prepared nothing.",
                "decision": "unreadable",
                "action": {"type": "denied", "data": _stringify({"reason": reason})},
            }

        now = time.time()
        decision = evaluate(
            mandate,
            kind=kind,
            amount_usd=amount_usd,
            token=token,
            protocol=protocol,
            now=now,
        )
        if decision.allowed:
            return None
        if decision.code == "mandate_required":
            wish = {
                "max_per_action_usd": 200,
                "period_budget_usd": 1000,
                "expires_at": 0,
                "stables_only": True,
                "allow_jito": False,
                "allow_kamino": True,
            }
            return {
                "response": decision.reason,
                "spoken": "No mandate yet. Sign the default: 200 dollars per action, stablecoins, Kamino only.",
                "decision": decision.code,
                "action": {"type": "mandate", "data": _stringify(wish)},
            }
        return {
            "response": decision.reason,
            "spoken": decision.reason,
            "decision": decision.code,
            "action": {"type": "denied", "data": _stringify({"reason": decision.reason, "code": decision.code})},
        }

    async def _place(
        self, message: str, wallet_address: str | None, params: dict, wallet_verified: bool = False
    ) -> tuple:
        amount = params.get("amount_usd")
        protocol = params.get("protocol")
        if wallet_address and (amount is None or protocol is None):
            try:
                existing = await mandate_service.fetch(wallet_address)
            except MandateUnavailable:
                existing = None
            if existing is not None:
                if amount is None:
                    amount = existing.max_per_action_usd
                if protocol is None:
                    if existing.allow_kamino and (existing.stables_only or not existing.allow_jito):
                        protocol = "Kamino"
                    elif existing.allow_jito:
                        protocol = "Jito"
                    elif existing.allow_kamino:
                        protocol = "Kamino"
        if protocol is None:
            protocol = "Kamino"

        guard = await self._guard(
            wallet_address,
            kind="place",
            amount_usd=amount,
            token="USDC",
            protocol=protocol,
            wallet_verified=wallet_verified,
        )
        if guard is not None:
            return guard["response"], guard["spoken"], guard["action"], {"mandate": guard["decision"]}

        protocols = await defi_data_service.get_protocols()
        match = next((p for p in protocols if p["protocol"].lower() == protocol.lower()), None)
        apy = match["apy"] if match else None
        built = await placement_service.build(
            wallet=wallet_address or "",
            protocol=protocol,
            amount_usd=int(amount),
            apy=apy,
        )
        if built.get("status") == "error":
            text = f"The mandate allows this, but {protocol} did not build a transaction. {built.get('message', '')}"
            return text, text, {"type": "denied", "data": _stringify({"reason": text})}, built

        apy_text = f"{apy}%" if apy is not None else "live"
        executable = bool(built.get("executable"))
        text = (
            f"Inside the mandate: **${amount} USDC** into **{protocol}** at {apy_text} APY. "
            "This is a mainnet transaction. Your wallet has to be on mainnet-beta. "
            "I never sign it."
        )
        if not executable:
            text += " The venue returned a quote without a transaction, so there is nothing to sign yet."
        spoken = (
            f"Ready. {amount} dollars into {protocol}"
            + (f" at {apy} percent." if apy is not None else ".")
            + " Sign to send it. Mainnet."
        )
        action = {
            "type": "place",
            "data": _stringify(
                {
                    "protocol": protocol,
                    "amount": f"${amount} USDC",
                    "apy": apy_text,
                    "network": "mainnet",
                    "executable": executable,
                    "amount_usd": amount,
                    "transaction": built.get("transaction") or "",
                }
            ),
        }
        return text, spoken, action, built


    async def _guarded_payment(
        self, wallet_address: str | None, params: dict, wallet_verified: bool = False
    ) -> tuple:
        url = str(params.get("url") or "")
        amount = int(params.get("amount_usd") or 5)
        merchant = params.get("merchant_wallet")
        audit = await audit_payment(
            url,
            float(amount),
            merchant if isinstance(merchant, str) else None,
            caller=wallet_address or "anonymous",
        )
        if not audit.approved:
            spoken = audit.reason
            return (
                spoken,
                spoken,
                {"type": "subguard", "data": _stringify({**audit.as_dict(), "amount_usd": amount})},
                audit.as_dict(),
            )

        # Dollar cap only. A merchant payment is not a Jito or Kamino placement.
        guard = await self._guard(
            wallet_address,
            kind="bridge",
            amount_usd=amount,
            token="USDC",
            protocol=None,
            wallet_verified=wallet_verified,
        )
        if guard is not None:
            return (
                guard["response"],
                guard["spoken"],
                guard["action"],
                {**audit.as_dict(), "mandate": guard["decision"]},
            )

        if not audit.merchant_wallet:
            spoken = (
                f"Page checked for {amount} dollars. Give me the merchant address "
                "before I fund a one-shot vault."
            )
            text = f"{audit.reason}\n\n{spoken}"
        else:
            spoken = (
                f"Page checked. {amount} dollars, one merchant, ten minutes. "
                "Sign the ephemeral vault. It can pay only that address."
            )
            text = (
                f"{audit.reason}\n\n"
                "The vault is funded with exactly this amount, payable only to the audited merchant, "
                "and it expires in 10 minutes."
            )
        return (
            text,
            spoken,
            {
                "type": "subguard",
                "data": _stringify(
                    {
                        **audit.as_dict(),
                        "amount_usd": amount,
                        "ttl_seconds": 600,
                        "usdc_mint": settings.SUBGUARD_USDC_MINT,
                    }
                ),
            },
            audit.as_dict(),
        )


# Singleton
neuro_agent = NeuroAgent()
