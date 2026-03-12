import { Router, Request, Response } from 'express';
import { getAgentPolicy } from '../services/policyChecker';
import { lockedEscrowStore } from '../services/escrowClient';

const router = Router();

/** GET /agent/:agentId/balance — current USDCx balance + policy */
router.get('/:agentId/balance', async (req: Request, res: Response): Promise<void> => {
  const { agentId } = req.params;

  const policy = await getAgentPolicy(agentId);
  if (!policy) {
    res.status(404).json({ error: 'agent not found' });
    return;
  }

  res.json({
    agentId,
    owner:        policy.owner,
    balance:      policy.balance.toString(),
    maxPerTx:     policy.maxPerTx.toString(),
    dailyLimit:   policy.dailyLimit.toString(),
    spentToday:   policy.spentToday.toString(),
    onlyVerified: policy.onlyVerified,
    active:       policy.active,
  });
});

/** GET /agent/:agentId/history — in-memory locked escrows for this agent */
router.get('/:agentId/history', (req: Request, res: Response): void => {
  const { agentId } = req.params;

  const escrows = [...lockedEscrowStore.values()]
    .filter(e => e.agentId === agentId)
    .map(e => ({
      escrowId:      e.escrowId,
      vendor:        e.vendor,
      amount:        e.amount.toString(),
      status:        e.status,
      lockedAt:      e.lockedAt,
      disputeWindow: e.disputeWindow,
      memo:          e.memo,
      txId:          e.txId,
    }));

  res.json({ agentId, escrows });
});

export default router;
