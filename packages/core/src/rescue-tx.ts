import {
  Connection,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { OrderFlags, Side, createPhoenixClient } from "@ellipsis-labs/rise";

const DEFAULT_RPC = "https://api.mainnet-beta.solana.com";
const SIMULATION_TIMEOUT_MS = 30_000;
const USDC_DECIMALS = 6;

interface RiseAccountMeta {
  address: string;
  role: number;
}

export interface RiseInstruction {
  programAddress: string;
  accounts: readonly RiseAccountMeta[];
  data: Uint8Array;
}

export interface InstructionSummary {
  programId: string;
  accountCount: number;
  dataLength: number;
}

export interface AddCollateralRequest {
  kind: "add_collateral";
  authority: string;
  amountUsdc: number;
}

export interface ReducePositionRequest {
  kind: "reduce";
  authority: string;
  symbol: string;
  side: "long" | "short";
  baseUnits: number;
}

export type RescueTransactionRequest =
  AddCollateralRequest | ReducePositionRequest;

export interface BuiltRescueTransaction {
  kind: RescueTransactionRequest["kind"];
  instructions: InstructionSummary[];
  /** Unsigned, base64-encoded legacy transaction. */
  transaction: string;
  blockhash: string;
  lastValidBlockHeight: number;
  feePayer: string;
}

export interface SimulationReport {
  label: "SIMULATED";
  err: unknown;
  logs: string[];
  unitsConsumed: number | null;
  feePayer: string;
  feePayerLamports: number | null;
  simulatedAt: string;
}

export function rescueRpcUrl(): string {
  return (
    process.env.SOLANA_RPC_URL ??
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL ??
    DEFAULT_RPC
  );
}

function assertPublicKey(authority: string): string {
  try {
    return new PublicKey(authority).toBase58();
  } catch {
    throw new Error("A valid Solana authority public key is required.");
  }
}

/**
 * Rise returns @solana/kit account metas with bitflag roles
 * (readonly=0, writable=1, readonly signer=2, writable signer=3). Wallet
 * adapters and web3.js expect `pubkey`/`isSigner`/`isWritable`, so convert
 * explicitly instead of assuming the instruction shape.
 */
export function toWeb3Instruction(
  instruction: RiseInstruction,
): TransactionInstruction {
  if (!instruction.programAddress) {
    throw new Error(
      "Phoenix returned an instruction without a program address",
    );
  }
  return new TransactionInstruction({
    programId: new PublicKey(instruction.programAddress),
    keys: instruction.accounts.map((account) => ({
      pubkey: new PublicKey(account.address),
      isSigner: (account.role & 2) === 2,
      isWritable: (account.role & 1) === 1,
    })),
    data: Buffer.from(instruction.data),
  });
}

function summarize(instruction: TransactionInstruction): InstructionSummary {
  return {
    programId: instruction.programId.toBase58(),
    accountCount: instruction.keys.length,
    dataLength: instruction.data.length,
  };
}

export async function buildRescueTransaction(
  request: RescueTransactionRequest,
  rpcUrl: string = rescueRpcUrl(),
): Promise<BuiltRescueTransaction> {
  const authority = assertPublicKey(request.authority);
  const client = createPhoenixClient({
    ws: false,
    rpcUrl,
    exchangeMetadata: { stream: false, api: { liveUpdates: "none" } },
  });

  try {
    await client.exchange.ready();
    let instructions: TransactionInstruction[];
    if (request.kind === "add_collateral") {
      if (!Number.isFinite(request.amountUsdc) || request.amountUsdc <= 0) {
        throw new Error("Deposit amount must be greater than zero.");
      }
      const amount = BigInt(
        Math.round(request.amountUsdc * 10 ** USDC_DECIMALS),
      );
      const deposit = await client.ixs.buildDepositIxs({
        authority,
        amount,
      } as never);
      instructions = deposit.instructions.map((instruction) =>
        toWeb3Instruction(instruction as unknown as RiseInstruction),
      );
    } else {
      if (!Number.isFinite(request.baseUnits) || request.baseUnits <= 0) {
        throw new Error("Reduce size must be greater than zero.");
      }
      const orderPacket = await client.orderPackets.buildMarketOrderPacket({
        symbol: request.symbol,
        side: request.side === "long" ? Side.Ask : Side.Bid,
        baseUnits: request.baseUnits,
        priceLimitUsd: null,
        orderFlags: OrderFlags.ReduceOnly,
      });
      const reduce = await client.ixs.buildPlaceMarketOrder({
        authority,
        symbol: request.symbol,
        orderPacket,
      } as never);
      instructions = [toWeb3Instruction(reduce as unknown as RiseInstruction)];
    }

    const connection = new Connection(rpcUrl, "confirmed");
    const { blockhash, lastValidBlockHeight } =
      await connection.getLatestBlockhash("confirmed");
    const message = new TransactionMessage({
      payerKey: new PublicKey(authority),
      recentBlockhash: blockhash,
      instructions,
    }).compileToV0Message();
    const transaction = new VersionedTransaction(message);

    return {
      kind: request.kind,
      instructions: instructions.map(summarize),
      transaction: Buffer.from(transaction.serialize()).toString("base64"),
      blockhash,
      lastValidBlockHeight,
      feePayer: authority,
    };
  } finally {
    client.dispose();
  }
}

async function withTimeout<T>(
  promise: Promise<T>,
  milliseconds: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Simulation timed out.")),
          milliseconds,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Simulates an unsigned transaction; the cluster never stores or executes it. */
export async function simulateRescueTransaction(
  serialized: string,
  rpcUrl: string = rescueRpcUrl(),
): Promise<SimulationReport> {
  const transaction = VersionedTransaction.deserialize(
    Buffer.from(serialized, "base64"),
  );
  const feePayer = transaction.message.staticAccountKeys[0]?.toBase58() ?? "";
  const connection = new Connection(rpcUrl, "confirmed");
  const [simulation, balance] = await withTimeout(
    Promise.all([
      connection.simulateTransaction(transaction, {
        sigVerify: false,
        replaceRecentBlockhash: true,
        commitment: "confirmed",
      }),
      feePayer
        ? connection.getBalance(new PublicKey(feePayer), "confirmed")
        : Promise.resolve(0),
    ]),
    SIMULATION_TIMEOUT_MS,
  );

  return {
    label: "SIMULATED",
    err: simulation.value.err,
    logs: (simulation.value.logs ?? [])
      .slice(0, 60)
      .map((line) => line.slice(0, 400)),
    unitsConsumed: simulation.value.unitsConsumed ?? null,
    feePayer,
    feePayerLamports: balance,
    simulatedAt: new Date().toISOString(),
  };
}
