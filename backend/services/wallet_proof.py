"""Prove that a chat caller controls the wallet whose mandate is being read."""

from __future__ import annotations

import time

from nacl.exceptions import BadSignatureError
from nacl.signing import VerifyKey
from solders.pubkey import Pubkey
from solders.signature import Signature

PROOF_PREFIX = "NEURO-WALLET:"
PROOF_TTL_SECONDS = 300


def verify_wallet_proof(wallet: str, message: str, signature_b58: str) -> bool:
    """Accept `NEURO-WALLET:<pubkey>:<unix seconds>` signed by that pubkey."""
    prefix = f"{PROOF_PREFIX}{wallet}:"
    if not message.startswith(prefix):
        return False
    try:
        signed_at = int(message[len(prefix):])
        pubkey = Pubkey.from_string(wallet)
        signature = Signature.from_string(signature_b58)
    except (ValueError, Exception):
        return False
    if abs(time.time() - signed_at) > PROOF_TTL_SECONDS:
        return False
    try:
        VerifyKey(bytes(pubkey)).verify(message.encode(), bytes(signature))
    except BadSignatureError:
        return False
    return True
