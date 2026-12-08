/** Boundary for Rise instruction values before wallet-adapter conversion. */
export interface Web3Instruction {
  programId: { toBase58(): string };
  keys: readonly unknown[];
  data: Uint8Array;
}
export function assertWeb3Instruction(
  value: unknown,
): asserts value is Web3Instruction {
  if (
    typeof value !== "object" ||
    value === null ||
    !("programId" in value) ||
    !("data" in value)
  )
    throw new Error("Rise did not return a web3.js-compatible instruction");
}
