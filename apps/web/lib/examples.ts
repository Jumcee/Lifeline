export interface ExampleAccount {
  authority: string;
  label: string;
  description: string;
}

/**
 * Real public Phoenix authorities discovered from public market fills.
 * These are on-chain addresses only; no private information is used.
 * /api/phoenix/examples re-verifies that each still has open positions.
 */
export const EXAMPLE_ACCOUNTS: ExampleAccount[] = [
  {
    authority: "TEY5zgBjT247DQ5n9EiHrLmHW6TZmxRFRqLqGf4FQNQ",
    label: "Large SOL short",
    description: "Single SOL position, USDC collateral",
  },
  {
    authority: "FHTzANYGxdGewxAwofJ6NKhUtEoPkXu4aBrE3hjeNGfp",
    label: "Mixed book",
    description: "SOL short plus a tokenized-equity long",
  },
  {
    authority: "DuyJffWSmNtaauW2UDiULLUeT1J57UQWphUoZCwvvDdm",
    label: "Diversified account",
    description: "Many small positions, USDC collateral",
  },
  {
    authority: "J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH",
    label: "Large multi-market account",
    description: "14 positions, includes SOL spot collateral",
  },
];
