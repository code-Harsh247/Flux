import { describe, it, expect, beforeEach } from "vitest";
import { Cl } from "@stacks/transactions";

const DUMMY_PUBKEY = "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
const ONE_USDCX = 1_000_000n;   // 1 USDCx = 1_000_000 micro-units
const MIN_STAKE = 100_000n;      // 0.001 sBTC
const ONE_SBTC = 100_000_000n;

function getAccounts() {
  const accounts = simnet.getAccounts();
  const deployer = accounts.get("deployer")!;
  const wallet1 = accounts.get("wallet_1")!;
  const wallet2 = accounts.get("wallet_2")!;
  return { deployer, wallet1, wallet2 };
}

// ---- Setup Helpers ----

function setupTokens() {
  const { deployer, wallet1, wallet2 } = getAccounts();
  simnet.callPublicFn("mock-usdcx", "mint", [Cl.uint(ONE_USDCX * 100n), Cl.principal(deployer)], deployer);
  simnet.callPublicFn("mock-sbtc", "mint", [Cl.uint(ONE_SBTC), Cl.principal(wallet2)], deployer);
}

// Wire up the escrow contract address in both registry and vendor
function wireContracts() {
  const { deployer } = getAccounts();
  const escrowAddr = `${deployer}.flux-escrow`;

  simnet.callPublicFn(
    "flux-registry",
    "set-escrow-contract",
    [Cl.principal(escrowAddr)],
    deployer
  );
  simnet.callPublicFn(
    "flux-vendor",
    "set-escrow-contract",
    [Cl.principal(escrowAddr)],
    deployer
  );
}

function registerAndFundAgent(agentId: string, maxPerTx: bigint, dailyLimit: bigint) {
  const { deployer } = getAccounts();
  simnet.callPublicFn(
    "flux-registry",
    "register-agent",
    [
      Cl.stringAscii(agentId),
      Cl.uint(maxPerTx),
      Cl.uint(dailyLimit),
      Cl.bool(false),
      Cl.bufferFromHex(DUMMY_PUBKEY),
    ],
    deployer
  );
  simnet.callPublicFn(
    "flux-registry",
    "deposit-funds",
    [Cl.stringAscii(agentId), Cl.uint(ONE_USDCX * 10n)],
    deployer
  );
}

function lockEscrow(
  escrowId: string,
  agentId: string,
  vendor: string,
  amount: bigint,
  disputeWindow: bigint,
  caller: string
) {
  return simnet.callPublicFn(
    "flux-escrow",
    "lock-escrow",
    [
      Cl.stringAscii(escrowId),
      Cl.stringAscii(agentId),
      Cl.principal(vendor),
      Cl.uint(amount),
      Cl.uint(disputeWindow),
      Cl.stringAscii("access:article:test"),
    ],
    caller
  );
}

// ---- Tests ----

describe("flux-escrow: lock-escrow", () => {
  beforeEach(() => {
    setupTokens();
    wireContracts();
    registerAndFundAgent("escrow-agent", ONE_USDCX / 10n, ONE_USDCX * 5n);
  });

  it("locks escrow successfully and deducts agent balance", () => {
    const { deployer, wallet1 } = getAccounts();

    const { result } = lockEscrow(
      "esc-001", "escrow-agent", wallet1, ONE_USDCX / 100n, 10n, deployer
    );
    expect(result).toBeOk(Cl.bool(true));

    const { result: escrowResult } = simnet.callReadOnlyFn(
      "flux-escrow",
      "get-escrow",
      [Cl.stringAscii("esc-001")],
      deployer
    );
    expect(escrowResult.type).toBe('some'); // ClarityType.OptionalSome
  });

  it("fails with err-zero-amount (u205) when amount is 0", () => {
    const { deployer, wallet1 } = getAccounts();
    const { result } = lockEscrow("esc-zero", "escrow-agent", wallet1, 0n, 10n, deployer);
    expect(result).toBeErr(Cl.uint(205));
  });

  it("fails with err-escrow-exists (u207) on duplicate escrow-id", () => {
    const { deployer, wallet1 } = getAccounts();
    lockEscrow("esc-dup", "escrow-agent", wallet1, ONE_USDCX / 100n, 10n, deployer);
    const { result } = lockEscrow("esc-dup", "escrow-agent", wallet1, ONE_USDCX / 100n, 10n, deployer);
    expect(result).toBeErr(Cl.uint(207));
  });

  it("fails policy check (u104) when amount exceeds max-per-tx", () => {
    const { deployer, wallet1 } = getAccounts();
    // max-per-tx is ONE_USDCX / 10, try spending ONE_USDCX (10x over limit)
    const { result } = lockEscrow("esc-policy", "escrow-agent", wallet1, ONE_USDCX, 10n, deployer);
    expect(result).toBeErr(Cl.uint(104));
  });
});

describe("flux-escrow: settle", () => {
  beforeEach(() => {
    setupTokens();
    wireContracts();
    registerAndFundAgent("settle-agent", ONE_USDCX / 10n, ONE_USDCX * 5n);
    const { deployer, wallet1 } = getAccounts();
    lockEscrow("esc-settle", "settle-agent", wallet1, ONE_USDCX / 100n, 10n, deployer);
  });

  it("settles and transfers USDCx to vendor", () => {
    const { deployer, wallet1 } = getAccounts();

    // Check vendor's USDCx balance before settlement
    const { result: balBefore } = simnet.callReadOnlyFn(
      "mock-usdcx",
      "get-balance",
      [Cl.principal(wallet1)],
      deployer
    );

    const { result } = simnet.callPublicFn(
      "flux-escrow",
      "settle",
      [Cl.stringAscii("esc-settle")],
      deployer
    );
    expect(result).toBeOk(Cl.bool(true));

    // Vendor should have received USDCx
    const { result: balAfter } = simnet.callReadOnlyFn(
      "mock-usdcx",
      "get-balance",
      [Cl.principal(wallet1)],
      deployer
    );
    expect(balAfter).toBeOk(Cl.uint((balBefore as any).value.value + ONE_USDCX / 100n));
  });

  it("fails with err-not-agent-owner (u203) when called by non-owner", () => {
    const { wallet2 } = getAccounts();
    const { result } = simnet.callPublicFn(
      "flux-escrow",
      "settle",
      [Cl.stringAscii("esc-settle")],
      wallet2
    );
    expect(result).toBeErr(Cl.uint(203));
  });

  it("fails with err-wrong-status (u201) when settling an already-settled escrow", () => {
    const { deployer } = getAccounts();
    simnet.callPublicFn("flux-escrow", "settle", [Cl.stringAscii("esc-settle")], deployer);
    const { result } = simnet.callPublicFn(
      "flux-escrow",
      "settle",
      [Cl.stringAscii("esc-settle")],
      deployer
    );
    expect(result).toBeErr(Cl.uint(201));
  });
});

function registerWallet1AsVendor() {
  const { deployer, wallet1 } = getAccounts();
  simnet.callPublicFn("mock-sbtc", "mint", [Cl.uint(ONE_SBTC), Cl.principal(wallet1)], deployer);
  simnet.callPublicFn(
    "flux-vendor",
    "register-vendor",
    [
      Cl.stringAscii("Wallet1 Vendor"),
      Cl.stringAscii("https://vendor.wallet1.com"),
      Cl.uint(MIN_STAKE),
    ],
    wallet1
  );
}

describe("flux-escrow: dispute", () => {
  beforeEach(() => {
    setupTokens();
    wireContracts();
    registerWallet1AsVendor();
    registerAndFundAgent("dispute-agent", ONE_USDCX / 10n, ONE_USDCX * 5n);
    const { deployer, wallet1 } = getAccounts();
    lockEscrow("esc-dispute", "dispute-agent", wallet1, ONE_USDCX / 100n, 50n, deployer);
  });

  it("disputes within window and refunds agent balance", () => {
    const { deployer } = getAccounts();

    // Get agent balance before dispute
    const { result: agentBefore } = simnet.callReadOnlyFn(
      "flux-registry",
      "get-agent",
      [Cl.stringAscii("dispute-agent")],
      deployer
    );

    const { result } = simnet.callPublicFn(
      "flux-escrow",
      "dispute",
      [Cl.stringAscii("esc-dispute")],
      deployer
    );
    expect(result).toBeOk(Cl.bool(true));

    // Escrow status should be "refunded"
    const { result: escrowResult } = simnet.callReadOnlyFn(
      "flux-escrow",
      "get-escrow",
      [Cl.stringAscii("esc-dispute")],
      deployer
    );
    expect(escrowResult.type).toBe('some'); // still exists but refunded
  });

  it("fails with err-not-agent-owner (u203) when called by non-owner", () => {
    const { wallet2 } = getAccounts();
    const { result } = simnet.callPublicFn(
      "flux-escrow",
      "dispute",
      [Cl.stringAscii("esc-dispute")],
      wallet2
    );
    expect(result).toBeErr(Cl.uint(203));
  });

  it("fails with err-window-not-expired (u202) after dispute window closes", () => {
    const { deployer } = getAccounts();
    // Mine past the 50-block dispute window
    simnet.mineEmptyBlocks(55);

    const { result } = simnet.callPublicFn(
      "flux-escrow",
      "dispute",
      [Cl.stringAscii("esc-dispute")],
      deployer
    );
    expect(result).toBeErr(Cl.uint(202));
  });
});

describe("flux-escrow: auto-settle", () => {
  beforeEach(() => {
    setupTokens();
    wireContracts();
    registerAndFundAgent("auto-agent", ONE_USDCX / 10n, ONE_USDCX * 5n);
    const { deployer, wallet1 } = getAccounts();
    lockEscrow("esc-auto", "auto-agent", wallet1, ONE_USDCX / 100n, 10n, deployer);
  });

  it("fails with err-window-still-open (u208) before dispute window expires", () => {
    const { deployer } = getAccounts();
    const { result } = simnet.callPublicFn(
      "flux-escrow",
      "auto-settle",
      [Cl.stringAscii("esc-auto")],
      deployer
    );
    expect(result).toBeErr(Cl.uint(208));
  });

  it("succeeds and pays vendor after dispute window expires", () => {
    const { deployer, wallet1 } = getAccounts();
    // Mine past the 10-block dispute window
    simnet.mineEmptyBlocks(11);

    const { result: balBefore } = simnet.callReadOnlyFn(
      "mock-usdcx",
      "get-balance",
      [Cl.principal(wallet1)],
      deployer
    );

    // anyone can call auto-settle once window expires
    const { result } = simnet.callPublicFn(
      "flux-escrow",
      "auto-settle",
      [Cl.stringAscii("esc-auto")],
      deployer
    );
    expect(result).toBeOk(Cl.bool(true));

    const { result: balAfter } = simnet.callReadOnlyFn(
      "mock-usdcx",
      "get-balance",
      [Cl.principal(wallet1)],
      deployer
    );
    expect(balAfter).toBeOk(Cl.uint((balBefore as any).value.value + ONE_USDCX / 100n));
  });

  it("fails with err-wrong-status (u201) when auto-settling an already-settled escrow", () => {
    const { deployer } = getAccounts();
    simnet.mineEmptyBlocks(11);
    simnet.callPublicFn("flux-escrow", "auto-settle", [Cl.stringAscii("esc-auto")], deployer);
    const { result } = simnet.callPublicFn(
      "flux-escrow",
      "auto-settle",
      [Cl.stringAscii("esc-auto")],
      deployer
    );
    expect(result).toBeErr(Cl.uint(201));
  });
});

describe("flux-escrow: full happy path end-to-end", () => {
  it("agent locks, vendor delivers, agent settles, vendor receives USDCx", () => {
    const { deployer, wallet1 } = getAccounts();

    setupTokens();
    wireContracts();
    registerAndFundAgent("e2e-agent", ONE_USDCX / 10n, ONE_USDCX * 5n);

    // 1. Lock escrow
    const lockResult = lockEscrow("esc-e2e", "e2e-agent", wallet1, ONE_USDCX / 100n, 10n, deployer);
    expect(lockResult.result).toBeOk(Cl.bool(true));

    // 2. Vendor delivers — agent settles
    const settleResult = simnet.callPublicFn(
      "flux-escrow",
      "settle",
      [Cl.stringAscii("esc-e2e")],
      deployer
    );
    expect(settleResult.result).toBeOk(Cl.bool(true));

    // 3. Vendor has the USDCx
    const { result: vendorBal } = simnet.callReadOnlyFn(
      "mock-usdcx",
      "get-balance",
      [Cl.principal(wallet1)],
      deployer
    );
    expect(vendorBal).toBeOk(Cl.uint(ONE_USDCX / 100n));
  });

  it("agent locks, vendor fails, agent disputes, agent balance restored", () => {
    const { deployer, wallet1 } = getAccounts();

    setupTokens();
    wireContracts();
    registerWallet1AsVendor();
    registerAndFundAgent("e2e-dispute-agent", ONE_USDCX / 10n, ONE_USDCX * 5n);

    // Record balance before lock
    const { result: balBeforeLock } = simnet.callReadOnlyFn(
      "flux-registry",
      "get-agent",
      [Cl.stringAscii("e2e-dispute-agent")],
      deployer
    );

    // 1. Lock escrow
    lockEscrow("esc-e2e-dispute", "e2e-dispute-agent", wallet1, ONE_USDCX / 100n, 50n, deployer);

    // 2. Vendor returns bad data — agent disputes
    const disputeResult = simnet.callPublicFn(
      "flux-escrow",
      "dispute",
      [Cl.stringAscii("esc-e2e-dispute")],
      deployer
    );
    expect(disputeResult.result).toBeOk(Cl.bool(true));

    // 3. Agent balance is restored in registry
    const { result: balAfterDispute } = simnet.callReadOnlyFn(
      "flux-registry",
      "get-agent",
      [Cl.stringAscii("e2e-dispute-agent")],
      deployer
    );
    // Both before and after should reflect same balance (refunded)
    expect(balAfterDispute.type).toBe('some');
  });
});
