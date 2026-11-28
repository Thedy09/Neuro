import React, { useState } from "react";
import { View, Text, Pressable, ActivityIndicator } from "react-native";
import { Keypair, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import type { ChatAction } from "../store/chatStore";
import { useI18n } from "../i18n";
import {
  buildGuardedPayment,
  buildInitializeEphemeralVault,
  buildMandateInstruction,
  buildPauseInstruction,
  buildRecordSpendInstruction,
  decodeTermsHash,
  mandatePda,
  randomSessionId,
  wishFromAction,
} from "../lib/chainTx";
import { connection, useWalletStore } from "../store/walletStore";

interface ActionCardProps {
  action: ChatAction;
}

const HIDDEN = new Set([
  "transaction",
  "amount_usd",
  "executable",
  "max_per_action_usd",
  "period_budget_usd",
  "expires_at",
  "stables_only",
  "allow_jito",
  "allow_kamino",
  "paused",
]);

type Funded = {
  session: Keypair;
  sessionId: bigint;
  merchant: string;
  mint: string;
  amount: number;
};

export function ActionCard({ action }: ActionCardProps) {
  const { t } = useI18n();
  const publicKey = useWalletStore((s) => s.publicKey);
  const signAndSendTransaction = useWalletStore((s) => s.signAndSendTransaction);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [funded, setFunded] = useState<Funded | null>(null);

  const label = t(`chat.actionLabels.${action.type}`);
  const visible = Object.entries(action.data).filter(([key]) => !HIDDEN.has(key));
  const canSign =
    action.type === "mandate" ||
    action.type === "pause" ||
    (action.type === "place" &&
      action.data.executable === "true" &&
      !!action.data.transaction) ||
    (action.type === "subguard" &&
      action.data.approved === "true" &&
      !!action.data.merchant_wallet);

  const prepare = async (tx: Transaction) => {
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
    tx.recentBlockhash = blockhash;
    tx.lastValidBlockHeight = lastValidBlockHeight;
    if (publicKey) tx.feePayer = publicKey;
    return tx;
  };

  const sign = async () => {
    if (!publicKey) {
      setStatus(t("hero.ctaDisconnected"));
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      if (action.type === "mandate") {
        const existing = await connection.getAccountInfo(mandatePda(publicKey));
        const tx = await prepare(
          new Transaction().add(
            buildMandateInstruction(publicKey, wishFromAction(action.data), existing != null),
          ),
        );
        setStatus(await signAndSendTransaction(tx));
        return;
      }
      if (action.type === "pause") {
        const tx = await prepare(
          new Transaction().add(
            buildPauseInstruction(publicKey, action.data.paused !== "false"),
          ),
        );
        setStatus(await signAndSendTransaction(tx));
        return;
      }
      if (action.type === "subguard" && action.data.merchant_wallet) {
        const amount = Number(action.data.amount_usd || "0");
        const mint = action.data.usdc_mint;
        const merchant = action.data.merchant_wallet;
        if (!mint) throw new Error("Missing USDC mint");
        const micro = BigInt(Math.round(amount * 1_000_000));

        if (!funded) {
          const session = Keypair.generate();
          const sessionId = randomSessionId();
          const instructions = await buildInitializeEphemeralVault({
            connection,
            owner: publicKey,
            sessionSigner: session.publicKey,
            merchant: new PublicKey(merchant),
            usdcMint: new PublicKey(mint),
            sessionId,
            maxAmount: micro,
            ttlSeconds: Number(action.data.ttl_seconds || "600"),
            termsHash: decodeTermsHash(action.data.terms_hash || ""),
          });
          const tx = await prepare(new Transaction().add(...instructions));
          const signature = await signAndSendTransaction(tx);
          setFunded({ session, sessionId, merchant, mint, amount });
          try {
            const spend = await prepare(
              new Transaction().add(buildRecordSpendInstruction(publicKey, amount)),
            );
            await signAndSendTransaction(spend);
          } catch {
            /* The vault is funded even if the mandate budget write fails. */
          }
          setStatus(signature);
          return;
        }

        const instructions = await buildGuardedPayment({
          connection,
          owner: publicKey,
          sessionSigner: funded.session.publicKey,
          merchant: new PublicKey(funded.merchant),
          usdcMint: new PublicKey(funded.mint),
          sessionId: funded.sessionId,
          amount: BigInt(Math.round(funded.amount * 1_000_000)),
        });
        const tx = await prepare(new Transaction().add(...instructions));
        tx.partialSign(funded.session);
        const signature = await signAndSendTransaction(tx);
        setFunded(null);
        setStatus(signature);
        return;
      }
      if (action.type === "place" && action.data.transaction) {
        const raw = Buffer.from(action.data.transaction, "base64");
        const vtx = VersionedTransaction.deserialize(raw);
        const signature = await signAndSendTransaction(vtx);
        const amount = Number(action.data.amount_usd);
        if (Number.isFinite(amount) && amount > 0) {
          try {
            const spend = await prepare(
              new Transaction().add(buildRecordSpendInstruction(publicKey, amount)),
            );
            await signAndSendTransaction(spend);
          } catch {
            setStatus(signature);
            return;
          }
        }
        setStatus(signature);
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Signature failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="ml-[35px] mb-3 bg-neuro-cyan/5 border border-neuro-cyan/20 rounded-xl p-4">
      <Text className="text-neuro-cyan text-[10px] font-semibold uppercase tracking-wider mb-3">
        {label}
      </Text>
      <View className="flex-row flex-wrap gap-y-2">
        {visible.map(([key, value]) => (
          <View key={key} className="w-1/2 pr-2">
            <Text className="text-neuro-muted text-[10px] uppercase tracking-wider">{key}</Text>
            <Text className="text-white text-sm font-medium">{value}</Text>
          </View>
        ))}
      </View>
      {canSign && (
        <Pressable
          onPress={() => void sign()}
          disabled={busy}
          className="bg-neuro-cyan rounded-lg py-2.5 mt-3 items-center active:opacity-80"
        >
          {busy ? (
            <ActivityIndicator color="#100E0C" />
          ) : (
            <Text className="text-neuro-bg text-xs font-semibold">
              {funded ? t("chat.payMerchant") : t("chat.executeTransaction")}
            </Text>
          )}
        </Pressable>
      )}
      {status ? (
        <Text className="text-neuro-muted text-[10px] font-mono mt-2">{status}</Text>
      ) : null}
    </View>
  );
}
