import pino from 'pino';
import { config } from '../config';
import { lockedEscrowStore, autoSettleEscrow } from './escrowClient';
import { emit } from '../websocket/eventBus';

const log = pino({ name: 'autoSettler' });

async function getCurrentBlockHeight(): Promise<number> {
  const response = await fetch(`${config.stacksApiUrl}/v2/info`);
  if (!response.ok) throw new Error(`Stacks API error: ${response.status}`);
  const data = await response.json() as { stacks_tip_height?: number };
  if (typeof data.stacks_tip_height !== 'number') {
    throw new Error('stacks_tip_height missing from /v2/info response');
  }
  return data.stacks_tip_height;
}

async function runSettlementCycle(): Promise<void> {
  if (lockedEscrowStore.size === 0) return;

  let currentBlock: number;
  try {
    currentBlock = await getCurrentBlockHeight();
  } catch (err) {
    log.warn({ err }, 'failed to fetch block height; skipping cycle');
    return;
  }

  log.debug({ currentBlock, pending: lockedEscrowStore.size }, 'running settlement cycle');

  for (const [escrowId, escrow] of lockedEscrowStore) {
    const expiresAt = escrow.lockedAt + escrow.disputeWindow;

    // lockedAt = 0 means we haven't synced the block height yet; re-read from chain
    if (escrow.lockedAt === 0) continue;

    if (currentBlock <= expiresAt) continue;

    log.info({ escrowId, expiresAt, currentBlock }, 'dispute window expired, auto-settling');

    try {
      const txId = await autoSettleEscrow(escrowId);
      log.info({ escrowId, txId }, 'auto-settle broadcast');
      emit('escrow:auto-settled', { escrowId, agentId: escrow.agentId, txId });
    } catch (err) {
      log.error({ err, escrowId }, 'auto-settle failed');
    }
  }
}

export function startAutoSettler(): NodeJS.Timeout {
  log.info(
    { intervalMs: config.autoSettlerIntervalMs },
    'auto-settler started'
  );
  return setInterval(() => {
    runSettlementCycle().catch(err => log.error({ err }, 'settlement cycle error'));
  }, config.autoSettlerIntervalMs);
}
