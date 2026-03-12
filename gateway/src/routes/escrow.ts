import { Router, Request, Response } from 'express';
import pino from 'pino';
import { getEscrowOnChain, settleEscrow, disputeEscrow } from '../services/escrowClient';
import { emit } from '../websocket/eventBus';

const router = Router();
const log = pino({ name: 'escrow-route' });

/** GET /escrow/:escrowId — current on-chain state */
router.get('/:escrowId', async (req: Request, res: Response): Promise<void> => {
  const { escrowId } = req.params;

  const escrow = await getEscrowOnChain(escrowId);
  if (!escrow) {
    res.status(404).json({ error: 'escrow not found' });
    return;
  }

  res.json({
    escrowId:                escrow.escrowId,
    agentId:                 escrow.agentId,
    vendor:                  escrow.vendor,
    amount:                  escrow.amount.toString(),
    status:                  escrow.status,
    lockedAt:                escrow.lockedAt,
    disputeWindowExpiresAt:  escrow.lockedAt + escrow.disputeWindow,
    memo:                    escrow.memo,
  });
});

/** POST /escrow/settle/:escrowId — agent confirms delivery */
router.post('/settle/:escrowId', async (req: Request, res: Response): Promise<void> => {
  const { escrowId } = req.params;
  const agentId = (req as any).agentId as string;

  log.info({ escrowId, agentId }, 'settle request');

  try {
    const txId = await settleEscrow(escrowId);
    emit('escrow:settled', { escrowId, agentId, txId });
    res.json({ ok: true, txId });
  } catch (err) {
    log.error({ err, escrowId }, 'settle failed');
    res.status(503).json({ error: 'settle_failed', detail: String(err) });
  }
});

/** POST /escrow/dispute/:escrowId — agent rejects delivery */
router.post('/dispute/:escrowId', async (req: Request, res: Response): Promise<void> => {
  const { escrowId } = req.params;
  const agentId = (req as any).agentId as string;

  const allowedReasons = ['empty_payload', 'http_error', 'schema_mismatch', 'timeout'];
  const reason = (req.body?.reason as string | undefined) ?? 'unspecified';

  if (!allowedReasons.includes(reason)) {
    res.status(400).json({ error: 'invalid reason', allowed: allowedReasons });
    return;
  }

  log.info({ escrowId, agentId, reason }, 'dispute request');

  try {
    const txId = await disputeEscrow(escrowId);
    emit('escrow:disputed', { escrowId, agentId, reason, txId });
    res.json({ ok: true, txId });
  } catch (err) {
    log.error({ err, escrowId }, 'dispute failed');
    res.status(503).json({ error: 'dispute_failed', detail: String(err) });
  }
});

export default router;
