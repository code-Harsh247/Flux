import {
  makeContractCall,
  broadcastTransaction,
  fetchCallReadOnlyFunction as callReadOnlyFunction,
  Cl,
} from '@stacks/transactions';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config';
import { EscrowRecord, EscrowStatus } from '../types/escrow';

// In-memory store of locked escrows for the auto-settler
// (keyed by escrowId)
export const lockedEscrowStore = new Map<string, EscrowRecord>();

interface LockParams {
  agentId: string;
  vendor: string;
  amount: bigint;
  memo: string;
  disputeWindow?: number;
}

interface LockResult {
  escrowId: string;
  txId: string;
}

async function broadcastContractCall(
  functionName: string,
  functionArgs: any[]
): Promise<string> {
  const tx = await makeContractCall({
    contractAddress: config.contracts.escrow.address,
    contractName: config.contracts.escrow.name,
    functionName,
    functionArgs,
    senderKey: config.gatewayPrivateKey,
    network: config.network as any,
  });

  const result = await broadcastTransaction({ transaction: tx, network: config.network as any });

  if ('error' in result && result.error) {
    throw new Error(`broadcast failed: ${result.error} — ${(result as any).reason ?? ''}`);
  }

  return result.txid;
}

export async function lockEscrow(params: LockParams): Promise<LockResult> {
  const escrowId = `esc_${uuidv4().replace(/-/g, '').slice(0, 24)}`;
  const disputeWindow = params.disputeWindow ?? config.defaultDisputeWindowBlocks;

  const txId = await broadcastContractCall('lock-escrow', [
    Cl.stringAscii(escrowId),
    Cl.stringAscii(params.agentId),
    Cl.principal(params.vendor),
    Cl.uint(params.amount),
    Cl.uint(BigInt(disputeWindow)),
    Cl.stringAscii(params.memo.slice(0, 128)),
  ]);

  // Track in memory for auto-settler
  lockedEscrowStore.set(escrowId, {
    escrowId,
    agentId: params.agentId,
    agentOwner: config.deployerAddress,
    vendor: params.vendor,
    amount: params.amount,
    lockedAt: 0, // will be updated when we read back from chain
    disputeWindow,
    status: 'locked',
    memo: params.memo,
    txId,
  });

  return { escrowId, txId };
}

export async function settleEscrow(escrowId: string): Promise<string> {
  const txId = await broadcastContractCall('settle', [Cl.stringAscii(escrowId)]);
  lockedEscrowStore.delete(escrowId);
  return txId;
}

export async function disputeEscrow(escrowId: string): Promise<string> {
  const txId = await broadcastContractCall('dispute', [Cl.stringAscii(escrowId)]);
  lockedEscrowStore.delete(escrowId);
  return txId;
}

export async function autoSettleEscrow(escrowId: string): Promise<string> {
  const txId = await broadcastContractCall('auto-settle', [Cl.stringAscii(escrowId)]);
  lockedEscrowStore.delete(escrowId);
  return txId;
}

export async function getEscrowOnChain(escrowId: string): Promise<EscrowRecord | null> {
  try {
    const result: any = await callReadOnlyFunction({
      contractAddress: config.contracts.escrow.address,
      contractName: config.contracts.escrow.name,
      functionName: 'get-escrow',
      functionArgs: [Cl.stringAscii(escrowId)],
      network: config.network as any,
      senderAddress: config.deployerAddress,
    });

    if (result.type !== 'some') return null;
    const t = result.value.value as Record<string, any>;

    return {
      escrowId,
      agentId:       t['agent-id'].value as string,
      agentOwner:    t['agent-owner'].value as string,
      vendor:        t['vendor'].value as string,
      amount:        t['amount'].value as bigint,
      lockedAt:      Number(t['locked-at'].value),
      disputeWindow: Number(t['dispute-window'].value),
      status:        t['status'].value as EscrowStatus,
      memo:          t['memo'].value as string,
    };
  } catch {
    return null;
  }
}
