import 'dotenv/config';
import { z } from 'zod';
import { STACKS_TESTNET, STACKS_MAINNET, StacksNetwork } from '@stacks/network';

const EnvSchema = z.object({
  STACKS_NETWORK: z.enum(['testnet', 'mainnet', 'devnet']).default('testnet'),
  STACKS_API_URL: z.string().url().default('https://api.testnet.hiro.so'),
  DEPLOYER_ADDRESS: z.string().min(1),
  GATEWAY_PRIVATE_KEY: z.string().min(1),
  PORT: z.coerce.number().default(3001),
  AUTO_SETTLER_INTERVAL_MS: z.coerce.number().default(120000),
  DEFAULT_DISPUTE_WINDOW_BLOCKS: z.coerce.number().default(10),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error']).default('info'),
  SKIP_AUTH: z.string().transform(v => v === 'true').default('false'),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error(
    'Invalid gateway configuration:\n' +
    JSON.stringify(parsed.error.flatten().fieldErrors, null, 2)
  );
  process.exit(1);
}

const env = parsed.data;

function deriveNetwork(): StacksNetwork {
  const base = env.STACKS_NETWORK === 'mainnet' ? STACKS_MAINNET : STACKS_TESTNET;
  // client.baseUrl is the API URL used by the SDK
  return { ...base, client: { baseUrl: env.STACKS_API_URL } };
}

export const config = {
  stacksNetwork: env.STACKS_NETWORK,
  stacksApiUrl: env.STACKS_API_URL,
  network: deriveNetwork(),
  deployerAddress: env.DEPLOYER_ADDRESS,
  gatewayPrivateKey: env.GATEWAY_PRIVATE_KEY,
  port: env.PORT,
  autoSettlerIntervalMs: env.AUTO_SETTLER_INTERVAL_MS,
  defaultDisputeWindowBlocks: env.DEFAULT_DISPUTE_WINDOW_BLOCKS,
  logLevel: env.LOG_LEVEL,
  skipAuth: env.SKIP_AUTH,
  contracts: {
    registry: { address: env.DEPLOYER_ADDRESS, name: 'flux-registry' },
    escrow:   { address: env.DEPLOYER_ADDRESS, name: 'flux-escrow' },
    vendor:   { address: env.DEPLOYER_ADDRESS, name: 'flux-vendor' },
    usdcx:    { address: env.DEPLOYER_ADDRESS, name: 'mock-usdcx' },
  },
} as const;
