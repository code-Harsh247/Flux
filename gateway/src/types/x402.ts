import { z } from 'zod';

export const X402PayloadSchema = z.object({
  version: z.string(),
  network: z.literal('stacks'),
  token: z.literal('USDCx'),
  // amount is a micro-unit integer sent as a string to avoid JSON number precision loss
  amount: z.string().regex(/^\d+$/, 'amount must be a positive integer string'),
  recipient: z.string().min(1, 'recipient must be a valid Stacks principal'),
  expiry: z.number().int().positive(),
  memo: z.string().max(128),
  paymentEndpoint: z.string().url(),
});

export type X402Payload = z.infer<typeof X402PayloadSchema>;
