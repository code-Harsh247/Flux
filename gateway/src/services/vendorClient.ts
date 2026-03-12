import { fetchCallReadOnlyFunction as callReadOnlyFunction, Cl } from '@stacks/transactions';
import { config } from '../config';

// Check whether a vendor is verified (has sufficient sBTC stake, no unbonding)
export async function isVendorVerified(vendorAddress: string): Promise<boolean> {
  try {
    const result: any = await callReadOnlyFunction({
      contractAddress: config.contracts.vendor.address,
      contractName: config.contracts.vendor.name,
      functionName: 'is-verified',
      functionArgs: [Cl.principal(vendorAddress)],
      network: config.network as any,
      senderAddress: config.deployerAddress,
    });
    return result.type === 'true';
  } catch {
    return false;
  }
}

// Fetch raw vendor record from flux-vendor
export async function getVendor(vendorAddress: string): Promise<Record<string, unknown> | null> {
  try {
    const result: any = await callReadOnlyFunction({
      contractAddress: config.contracts.vendor.address,
      contractName: config.contracts.vendor.name,
      functionName: 'get-vendor',
      functionArgs: [Cl.principal(vendorAddress)],
      network: config.network as any,
      senderAddress: config.deployerAddress,
    });
    if (result.type !== 'some') return null;
    const t = result.value.value as Record<string, any>;
    return {
      sbтcStaked:    t['sbtc-staked'].value,
      disputeCount:  t['dispute-count'].value,
      endpoint:      t['endpoint'].value,
      name:          t['name'].value,
      registeredAt:  t['registered-at'].value,
      unbondingAt:   t['unbonding-at'].value,
    };
  } catch {
    return null;
  }
}
