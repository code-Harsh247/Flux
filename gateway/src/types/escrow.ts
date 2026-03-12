export type EscrowStatus = 'locked' | 'settled' | 'refunded';

export interface EscrowRecord {
  escrowId: string;
  agentId: string;
  agentOwner: string;
  vendor: string;
  amount: bigint;
  lockedAt: number;     // Stacks block height at lock time
  disputeWindow: number; // blocks until auto-settleable
  status: EscrowStatus;
  memo: string;
  txId?: string;        // broadcast transaction id
}
