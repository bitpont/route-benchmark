export interface Terms {
  inputAsset: string;
  inputDecimals: number;
  inputAmount: string;
  outputAsset: string;
  outputDecimals: number;
  slippageBps: number;
  contextId: string;
}
export type Settlement = { state: 'pending' | 'failed' } | {
  state: 'finalized';
  verified: boolean;
  /** Required for scoring when multiple providers use this quote ID in the dataset. */
  provider?: string;
  quoteId: string;
  receiptId: string;
  terms: Terms;
  submittedMs: number;
  settledMs: number;
  amountOut: string;
  externalCost: string;
};
export interface Sample {
  provider: string;
  quoteId: string;
  terms: Terms;
  quotedMs: number;
  receivedMs: number;
  expiresMs: number;
  amountOut: string;
  externalCost: string;
  settlement?: Settlement;
}
export interface Dataset {
  source: 'synthetic' | 'observed';
  asOfMs: number;
  providers: readonly string[];
  terms: Terms;
  maxAgeMs: number;
  maxSkewMs: number;
  rounds: ReadonlyArray<{ id: string; decisionMs: number; samples: readonly Sample[] }>;
}
export type Match = { matched: true; net: string[] } |
  { matched: false; issues: Array<{ provider: string | null; reason: string }> };
export interface Summary {
  matched: number;
  rows: Array<{ provider: string; totalNet: string; delta: string; deltaBps: string | null;
    wins: number; ties: number; losses: number }>;
}
export interface Report extends Omit<Dataset, 'rounds'> {
  baseline: string;
  total: number;
  quotes: Summary;
  settlements: Summary;
  rounds: Array<{ id: string; decisionMs: number; quotes: Match; settlements: Match | null }>;
}
export function compareRoutes(config: Dataset): Report;
