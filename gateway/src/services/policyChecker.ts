import { fetchCallReadOnlyFunction as callReadOnlyFunction, Cl } from '@stacks/transactions';
import { config } from '../config';
import { AgentPolicy } from '../types/agent';

type ReadResult<T> = { ok: true; value: T } | { ok: false; error: string };

// Read the agent tuple from flux-registry
async function fetchAgent(agentId: string): Promise<ReadResult<AgentPolicy>> {
  let result: any;
  try {
    result = await callReadOnlyFunction({
      contractAddress: config.contracts.registry.address,
      contractName: config.contracts.registry.name,
      functionName: 'get-agent',
      functionArgs: [Cl.stringAscii(agentId)],
      network: config.network as any,
      senderAddress: config.deployerAddress,
    });
  } catch (err) {
    return { ok: false, error: `RPC error: ${err}` };
  }

  if (result.type !== 'some') {
    return { ok: false, error: `agent not found: ${agentId}` };
  }

  const t = result.value.value as Record<string, any>;
  return {
    ok: true,
    value: {
      owner:         t['owner'].value as string,
      balance:       t['balance'].value as bigint,
      maxPerTx:      t['max-per-tx'].value as bigint,
      dailyLimit:    t['daily-limit'].value as bigint,
      spentToday:    t['spent-today'].value as bigint,
      dayResetBlock: t['day-reset-block'].value as bigint,
      onlyVerified:  t['only-verified'].type === 'true',
      active:        t['active'].type === 'true',
      publicKey:     Buffer.from(t['public-key'].value as Uint8Array).toString('hex'),
    },
  };
}

// Call flux-registry.check-policy (read-only)
export async function checkPolicy(
  agentId: string,
  amount: bigint,
  vendor: string
): Promise<{ allowed: boolean; error?: string }> {
  let result: any;
  try {
    result = await callReadOnlyFunction({
      contractAddress: config.contracts.registry.address,
      contractName: config.contracts.registry.name,
      functionName: 'check-policy',
      functionArgs: [
        Cl.stringAscii(agentId),
        Cl.uint(amount),
        Cl.principal(vendor),
      ],
      network: config.network as any,
      senderAddress: config.deployerAddress,
    });
  } catch (err) {
    return { allowed: false, error: `RPC error: ${err}` };
  }

  if (result.type === 'ok') return { allowed: true };
  return { allowed: false, error: `policy rejected: err u${result.value?.value}` };
}

// Return the agent's registered public key (for signature verification)
export async function getAgentPublicKey(agentId: string): Promise<string | null> {
  const r = await fetchAgent(agentId);
  return r.ok ? r.value.publicKey : null;
}

// Return the agent's current balance and policy info
export async function getAgentPolicy(agentId: string): Promise<AgentPolicy | null> {
  const r = await fetchAgent(agentId);
  return r.ok ? r.value : null;
}
