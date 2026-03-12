export interface AgentPolicy {
  owner: string;
  balance: bigint;
  maxPerTx: bigint;
  dailyLimit: bigint;
  spentToday: bigint;
  dayResetBlock: bigint;
  onlyVerified: boolean;
  active: boolean;
  publicKey: string; // 33-byte compressed secp256k1 hex
}
