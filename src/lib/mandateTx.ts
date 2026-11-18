/**
 * Client-side builders for the mandate instructions.
 * The wallet signs these. The backend never does.
 *
 * Layout and discriminators match the Anchor program. This file does not
 * go through the IDL coder so a mandate can be written before `anchor build`
 * regenerates the JSON.
 */

import {
  PublicKey,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import { NEURO_PROGRAM_ID } from "@/lib/configAddress";

const PROGRAM = new PublicKey(NEURO_PROGRAM_ID);

const INIT_MANDATE = Uint8Array.from([7, 251, 124, 114, 46, 104, 193, 22]);
const UPDATE_MANDATE = Uint8Array.from([69, 131, 248, 29, 105, 50, 139, 30]);
const SET_PAUSED = Uint8Array.from([91, 60, 125, 192, 176, 225, 166, 218]);
const RECORD_SPEND = Uint8Array.from([111, 102, 17, 64, 245, 202, 79, 55]);
const ACTIVATE_PRO = Uint8Array.from([177, 136, 124, 98, 234, 48, 47, 238]);

export interface MandateWish {
  maxPerActionUsd: number;
  periodBudgetUsd: number;
  expiresAt: number;
  stablesOnly: boolean;
  allowJito: boolean;
  allowKamino: boolean;
}

export function mandatePda(owner: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [owner.toBuffer(), Buffer.from("mandate")],
    PROGRAM,
  )[0];
}

export function globalConfigPda(): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("neuro-config")], PROGRAM)[0];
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

export function buildPauseInstruction(owner: PublicKey, paused: boolean): TransactionInstruction {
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

export function buildActivateProInstruction(
  owner: PublicKey,
  treasury: PublicKey,
  priceLamports: number,
  durationSecs: number,
): TransactionInstruction {
  const data = Buffer.alloc(24);
  data.set(ACTIVATE_PRO, 0);
  data.writeBigUInt64LE(BigInt(Math.max(0, Math.floor(priceLamports))), 8);
  data.writeBigInt64LE(BigInt(Math.floor(durationSecs)), 16);
  return new TransactionInstruction({
    programId: PROGRAM,
    keys: [
      { pubkey: mandatePda(owner), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: globalConfigPda(), isSigner: false, isWritable: false },
      { pubkey: treasury, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}
