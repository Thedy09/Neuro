import { Buffer } from "buffer";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";

const PROGRAM_ID =
  process.env.EXPO_PUBLIC_PROGRAM_ID ||
  "QnGoT9yvgVQkJ5DCQF55vVbJxDBM6i683vANbLcVicW";
const PROGRAM = new PublicKey(PROGRAM_ID);
const TOKEN_PROGRAM_ID = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
);
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
);

const INIT_VAULT = Uint8Array.from([184, 135, 64, 15, 120, 16, 213, 196]);
const PAY = Uint8Array.from([141, 154, 249, 73, 22, 23, 54, 80]);
const INIT_MANDATE = Uint8Array.from([7, 251, 124, 114, 46, 104, 193, 22]);
const UPDATE_MANDATE = Uint8Array.from([69, 131, 248, 29, 105, 50, 139, 30]);
const SET_PAUSED = Uint8Array.from([91, 60, 125, 192, 176, 225, 166, 218]);
const RECORD_SPEND = Uint8Array.from([111, 102, 17, 64, 245, 202, 79, 55]);

export function decodeTermsHash(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error("terms_hash must be 64 hex characters");
  }
  return Uint8Array.from(Buffer.from(hex, "hex"));
}

export function randomSessionId(): bigint {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let id = 0n;
  for (const byte of bytes) id = (id << 8n) + BigInt(byte);
  return id === 0n ? 1n : id;
}

export function associatedTokenAddress(
  mint: PublicKey,
  owner: PublicKey,
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  )[0];
}

function createAtaInstruction(
  payer: PublicKey,
  ata: PublicKey,
  owner: PublicKey,
  mint: PublicKey,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Buffer.alloc(0),
  });
}

export function ephemeralVaultPda(owner: PublicKey, sessionId: bigint): PublicKey {
  const session = Buffer.alloc(8);
  session.writeBigUInt64LE(sessionId);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("subguard_vault"), owner.toBuffer(), session],
    PROGRAM,
  )[0];
}

export function mandatePda(owner: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [owner.toBuffer(), Buffer.from("mandate")],
    PROGRAM,
  )[0];
}

export async function buildInitializeEphemeralVault(args: {
  connection: { getAccountInfo: (key: PublicKey) => Promise<unknown> };
  owner: PublicKey;
  sessionSigner: PublicKey;
  merchant: PublicKey;
  usdcMint: PublicKey;
  sessionId: bigint;
  maxAmount: bigint;
  ttlSeconds: number;
  termsHash: Uint8Array;
}): Promise<TransactionInstruction[]> {
  const vault = ephemeralVaultPda(args.owner, args.sessionId);
  const ownerAta = associatedTokenAddress(args.usdcMint, args.owner);
  const vaultAta = associatedTokenAddress(args.usdcMint, vault);
  const instructions: TransactionInstruction[] = [];
  if (!(await args.connection.getAccountInfo(ownerAta))) {
    instructions.push(createAtaInstruction(args.owner, ownerAta, args.owner, args.usdcMint));
  }
  if (args.termsHash.length !== 32) throw new Error("terms_hash must be 32 bytes");
  const data = Buffer.alloc(8 + 8 + 8 + 8 + 32);
  data.set(INIT_VAULT, 0);
  data.writeBigUInt64LE(args.sessionId, 8);
  data.writeBigUInt64LE(args.maxAmount, 16);
  data.writeBigInt64LE(BigInt(args.ttlSeconds), 24);
  data.set(args.termsHash, 32);
  instructions.push(
    new TransactionInstruction({
      programId: PROGRAM,
      keys: [
        { pubkey: vault, isSigner: false, isWritable: true },
        { pubkey: args.owner, isSigner: true, isWritable: true },
        { pubkey: args.sessionSigner, isSigner: false, isWritable: false },
        { pubkey: args.merchant, isSigner: false, isWritable: false },
        { pubkey: args.usdcMint, isSigner: false, isWritable: false },
        { pubkey: ownerAta, isSigner: false, isWritable: true },
        { pubkey: vaultAta, isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: ASSOCIATED_TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data,
    }),
  );
  return instructions;
}

export async function buildGuardedPayment(args: {
  connection: { getAccountInfo: (key: PublicKey) => Promise<unknown> };
  owner: PublicKey;
  sessionSigner: PublicKey;
  merchant: PublicKey;
  usdcMint: PublicKey;
  sessionId: bigint;
  amount: bigint;
}): Promise<TransactionInstruction[]> {
  const vault = ephemeralVaultPda(args.owner, args.sessionId);
  const vaultAta = associatedTokenAddress(args.usdcMint, vault);
  const merchantAta = associatedTokenAddress(args.usdcMint, args.merchant);
  const instructions: TransactionInstruction[] = [];
  if (!(await args.connection.getAccountInfo(merchantAta))) {
    instructions.push(
      createAtaInstruction(args.owner, merchantAta, args.merchant, args.usdcMint),
    );
  }
  const data = Buffer.alloc(16);
  data.set(PAY, 0);
  data.writeBigUInt64LE(args.amount, 8);
  instructions.push(
    new TransactionInstruction({
      programId: PROGRAM,
      keys: [
        { pubkey: vault, isSigner: false, isWritable: true },
        { pubkey: args.sessionSigner, isSigner: true, isWritable: false },
        { pubkey: args.owner, isSigner: true, isWritable: false },
        { pubkey: vaultAta, isSigner: false, isWritable: true },
        { pubkey: merchantAta, isSigner: false, isWritable: true },
        { pubkey: args.usdcMint, isSigner: false, isWritable: false },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      data,
    }),
  );
  return instructions;
}

interface MandateWish {
  maxPerActionUsd: number;
  periodBudgetUsd: number;
  expiresAt: number;
  stablesOnly: boolean;
  allowJito: boolean;
  allowKamino: boolean;
}

export function wishFromAction(data: Record<string, string>): MandateWish {
  const flag = (key: string, fallback: boolean) => {
    const raw = data[key];
    if (raw == null || raw === "") return fallback;
    return raw === "true" || raw === "1";
  };
  const num = (key: string, fallback: number) => {
    const parsed = Number(data[key]);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  return {
    maxPerActionUsd: num("max_per_action_usd", 200),
    periodBudgetUsd: num("period_budget_usd", 1000),
    expiresAt: num("expires_at", 0),
    stablesOnly: flag("stables_only", true),
    allowJito: flag("allow_jito", false),
    allowKamino: flag("allow_kamino", true),
  };
}

function encodeWish(wish: MandateWish): Buffer {
  const buf = Buffer.alloc(27);
  buf.writeBigUInt64LE(BigInt(Math.max(1, Math.floor(wish.maxPerActionUsd))), 0);
  buf.writeBigUInt64LE(BigInt(Math.max(1, Math.floor(wish.periodBudgetUsd))), 8);
  buf.writeBigInt64LE(BigInt(Math.floor(wish.expiresAt)), 16);
  buf.writeUInt8(wish.stablesOnly ? 1 : 0, 24);
  buf.writeUInt8(wish.allowJito ? 1 : 0, 25);
  buf.writeUInt8(wish.allowKamino ? 1 : 0, 26);
  return buf;
}

export function buildMandateInstruction(
  owner: PublicKey,
  wish: MandateWish,
  exists: boolean,
): TransactionInstruction {
  const data = Buffer.concat([
    Buffer.from(exists ? UPDATE_MANDATE : INIT_MANDATE),
    encodeWish(wish),
  ]);
  const keys = [
    { pubkey: mandatePda(owner), isSigner: false, isWritable: true },
    { pubkey: owner, isSigner: true, isWritable: !exists },
  ];
  if (!exists) {
    keys.push({ pubkey: SystemProgram.programId, isSigner: false, isWritable: false });
  }
  return new TransactionInstruction({ programId: PROGRAM, keys, data });
}

export function buildPauseInstruction(
  owner: PublicKey,
  paused: boolean,
): TransactionInstruction {
  const data = Buffer.concat([Buffer.from(SET_PAUSED), Buffer.from([paused ? 1 : 0])]);
  return new TransactionInstruction({
    programId: PROGRAM,
    keys: [
      { pubkey: mandatePda(owner), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data,
  });
}

export function buildRecordSpendInstruction(
  owner: PublicKey,
  amountUsd: number,
): TransactionInstruction {
  const data = Buffer.alloc(16);
  data.set(RECORD_SPEND, 0);
  data.writeBigUInt64LE(BigInt(Math.max(1, Math.floor(amountUsd))), 8);
  return new TransactionInstruction({
    programId: PROGRAM,
    keys: [
      { pubkey: mandatePda(owner), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data,
  });
}

export { Keypair };
