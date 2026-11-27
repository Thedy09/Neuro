/**
 * A short-lived signature proving the connected wallet owns the address
 * sent to the agent. The backend will not read another wallet's mandate.
 */

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function encodeBase58(bytes: Uint8Array): string {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) + BigInt(byte);
  let encoded = "";
  while (value > 0n) {
    encoded = ALPHABET[Number(value % 58n)] + encoded;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    encoded = `1${encoded}`;
  }
  return encoded || "1";
}

type CachedProof = {
  wallet: string;
  wallet_message: string;
  wallet_signature: string;
  expiresAt: number;
};

let cached: CachedProof | null = null;

export async function createWalletProof(
  wallet: string,
  signMessage: (message: Uint8Array) => Promise<Uint8Array>,
): Promise<Pick<CachedProof, "wallet_message" | "wallet_signature">> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.wallet === wallet && cached.expiresAt > now + 30) {
    return { wallet_message: cached.wallet_message, wallet_signature: cached.wallet_signature };
  }
  const wallet_message = `NEURO-WALLET:${wallet}:${now}`;
  const signature = await signMessage(new TextEncoder().encode(wallet_message));
  const wallet_signature = encodeBase58(signature);
  cached = { wallet, wallet_message, wallet_signature, expiresAt: now + 240 };
  return { wallet_message, wallet_signature };
}
