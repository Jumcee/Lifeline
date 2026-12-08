import { PublicKey } from "@solana/web3.js";
import nacl from "tweetnacl";

export const MAX_SIGNATURE_AGE_MS = 5 * 60_000;
const MAX_FUTURE_SKEW_MS = 60_000;

export interface SignedRequestBody {
  authority?: unknown;
  signature?: unknown;
  message?: unknown;
  timestamp?: unknown;
}

export type SignatureCheck =
  | { ok: true; authority: string; timestamp: number; message: string }
  | { ok: false; reason: string };

function decodeSignature(value: string): Uint8Array | null {
  const trimmed = value.trim();
  if (/^[0-9a-fA-F]{128}$/.test(trimmed)) {
    return Uint8Array.from(Buffer.from(trimmed, "hex"));
  }
  if (trimmed.length === 0) return null;
  const decoded = Buffer.from(trimmed, "base64");
  if (decoded.length !== nacl.sign.signatureLength) return null;
  return Uint8Array.from(decoded);
}

/**
 * Verify the detached signature over the exact `message` supplied by the
 * wallet. The signed text must include both the authority and timestamp so a
 * captured signature cannot be replayed against another wallet or time.
 */
export function verifySignedRequest(
  body: SignedRequestBody,
  now = Date.now(),
): SignatureCheck {
  const { authority, signature, message, timestamp } = body;
  if (
    typeof authority !== "string" ||
    typeof signature !== "string" ||
    typeof message !== "string" ||
    typeof timestamp !== "number" ||
    !Number.isFinite(timestamp)
  ) {
    return {
      ok: false,
      reason:
        "authority, signature, message and numeric timestamp are required",
    };
  }

  let publicKey: PublicKey;
  try {
    publicKey = new PublicKey(authority);
  } catch {
    return { ok: false, reason: "authority is not a valid Solana public key" };
  }

  if (timestamp > now + MAX_FUTURE_SKEW_MS) {
    return { ok: false, reason: "timestamp is in the future" };
  }
  if (now - timestamp > MAX_SIGNATURE_AGE_MS) {
    return { ok: false, reason: "signature is older than 5 minutes" };
  }
  if (!message.includes(authority)) {
    return { ok: false, reason: "signed message does not include authority" };
  }
  if (!message.includes(String(timestamp))) {
    return { ok: false, reason: "signed message does not include timestamp" };
  }
  if (message.length > 4_096) {
    return { ok: false, reason: "signed message is too long" };
  }

  const decoded = decodeSignature(signature);
  if (!decoded) {
    return { ok: false, reason: "signature must be 64 bytes in base64 or hex" };
  }

  const valid = nacl.sign.detached.verify(
    new TextEncoder().encode(message),
    decoded,
    publicKey.toBytes(),
  );
  if (!valid)
    return { ok: false, reason: "signature does not match authority" };
  return { ok: true, authority: publicKey.toBase58(), timestamp, message };
}
