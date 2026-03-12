import { describe, it, expect, beforeEach } from "vitest";
import { Cl } from "@stacks/transactions";

// Dummy 33-byte compressed public key for tests
const DUMMY_PUBKEY = "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";

// 1 USDCx = 1_000_000 micro-units (6 decimals)
const ONE_USDCX = 1_000_000n;

function getAccounts() {
  const accounts = simnet.getAccounts();
  const deployer = accounts.get("deployer")!;
  const wallet1 = accounts.get("wallet_1")!;
  const wallet2 = accounts.get("wallet_2")!;
  return { deployer, wallet1, wallet2 };
}

function mintUsdcx(recipient: string, amount: bigint) {
  return simnet.callPublicFn(
    "mock-usdcx",
    "mint",
    [Cl.uint(amount), Cl.principal(recipient)],
    simnet.getAccounts().get("deployer")!
  );
}

function registerAgent(
  agentId: string,
  maxPerTx: bigint,
  dailyLimit: bigint,
  caller: string,
  onlyVerified = false
) {
  return simnet.callPublicFn(
    "flux-registry",
    "register-agent",
    [
      Cl.stringAscii(agentId),
      Cl.uint(maxPerTx),
      Cl.uint(dailyLimit),
      Cl.bool(onlyVerified),
      Cl.bufferFromHex(DUMMY_PUBKEY),
    ],
    caller
  );
}

function depositFunds(agentId: string, amount: bigint, caller: string) {
  return simnet.callPublicFn(
    "flux-registry",
    "deposit-funds",
    [Cl.stringAscii(agentId), Cl.uint(amount)],
    caller
  );
}

// ---- Tests ----

describe("flux-registry: register-agent", () => {
  it("registers a new agent successfully", () => {
    const { deployer } = getAccounts();
    const { result } = registerAgent("agent-001", ONE_USDCX / 10n, ONE_USDCX, deployer);
    expect(result).toBeOk(Cl.bool(true));
  });

  it("fails with err-agent-exists (u108) if agent-id already taken", () => {
    const { deployer } = getAccounts();
    registerAgent("agent-dup", ONE_USDCX / 10n, ONE_USDCX, deployer);
    const { result } = registerAgent("agent-dup", ONE_USDCX / 10n, ONE_USDCX, deployer);
    expect(result).toBeErr(Cl.uint(108));
  });
});

describe("flux-registry: deposit-funds", () => {
  beforeEach(() => {
    const { deployer } = getAccounts();
    mintUsdcx(deployer, ONE_USDCX * 100n);
    registerAgent("agent-deposit", ONE_USDCX / 10n, ONE_USDCX * 5n, deployer);
  });

  it("deposits USDCx and increases agent balance", () => {
    const { deployer } = getAccounts();
    const { result } = depositFunds("agent-deposit", ONE_USDCX * 10n, deployer);
    expect(result).toBeOk(Cl.bool(true));
  });

  it("fails with err-not-owner (u101) if called by non-owner", () => {
    const { wallet1 } = getAccounts();
    const { result } = depositFunds("agent-deposit", ONE_USDCX, wallet1);
    expect(result).toBeErr(Cl.uint(101));
  });
});

describe("flux-registry: withdraw-funds", () => {
  beforeEach(() => {
    const { deployer } = getAccounts();
    mintUsdcx(deployer, ONE_USDCX * 100n);
    registerAgent("agent-withdraw", ONE_USDCX / 10n, ONE_USDCX * 5n, deployer);
    depositFunds("agent-withdraw", ONE_USDCX * 10n, deployer);
  });

  it("withdraws USDCx back to owner", () => {
    const { deployer } = getAccounts();
    const { result } = simnet.callPublicFn(
      "flux-registry",
      "withdraw-funds",
      [Cl.stringAscii("agent-withdraw"), Cl.uint(ONE_USDCX * 5n)],
      deployer
    );
    expect(result).toBeOk(Cl.bool(true));
  });

  it("fails with err-insufficient-balance (u103) when withdrawing more than balance", () => {
    const { deployer } = getAccounts();
    const { result } = simnet.callPublicFn(
      "flux-registry",
      "withdraw-funds",
      [Cl.stringAscii("agent-withdraw"), Cl.uint(ONE_USDCX * 999n)],
      deployer
    );
    expect(result).toBeErr(Cl.uint(103));
  });
});

describe("flux-registry: update-policy", () => {
  beforeEach(() => {
    const { deployer } = getAccounts();
    registerAgent("agent-policy", ONE_USDCX / 10n, ONE_USDCX, deployer);
  });

  it("updates policy for owner", () => {
    const { deployer } = getAccounts();
    const { result } = simnet.callPublicFn(
      "flux-registry",
      "update-policy",
      [
        Cl.stringAscii("agent-policy"),
        Cl.uint(ONE_USDCX / 5n),
        Cl.uint(ONE_USDCX * 2n),
        Cl.bool(false),
      ],
      deployer
    );
    expect(result).toBeOk(Cl.bool(true));
  });

  it("fails with err-not-owner (u101) for non-owner", () => {
    const { wallet1 } = getAccounts();
    const { result } = simnet.callPublicFn(
      "flux-registry",
      "update-policy",
      [
        Cl.stringAscii("agent-policy"),
        Cl.uint(ONE_USDCX / 5n),
        Cl.uint(ONE_USDCX * 2n),
        Cl.bool(false),
      ],
      wallet1
    );
    expect(result).toBeErr(Cl.uint(101));
  });
});

describe("flux-registry: pause-agent and resume-agent", () => {
  beforeEach(() => {
    const { deployer } = getAccounts();
    registerAgent("agent-pause", ONE_USDCX / 10n, ONE_USDCX, deployer);
  });

  it("pauses and resumes an agent", () => {
    const { deployer } = getAccounts();

    const { result: pauseResult } = simnet.callPublicFn(
      "flux-registry",
      "pause-agent",
      [Cl.stringAscii("agent-pause")],
      deployer
    );
    expect(pauseResult).toBeOk(Cl.bool(true));

    const { result: resumeResult } = simnet.callPublicFn(
      "flux-registry",
      "resume-agent",
      [Cl.stringAscii("agent-pause")],
      deployer
    );
    expect(resumeResult).toBeOk(Cl.bool(true));
  });
});

describe("flux-registry: check-policy", () => {
  beforeEach(() => {
    const { deployer, wallet1 } = getAccounts();
    mintUsdcx(deployer, ONE_USDCX * 100n);
    registerAgent("agent-check", ONE_USDCX / 10n, ONE_USDCX, deployer);
    depositFunds("agent-check", ONE_USDCX * 5n, deployer);
  });

  it("returns ok(true) for a valid amount", () => {
    const { deployer, wallet1 } = getAccounts();
    const { result } = simnet.callReadOnlyFn(
      "flux-registry",
      "check-policy",
      [Cl.stringAscii("agent-check"), Cl.uint(ONE_USDCX / 20n), Cl.principal(wallet1)],
      deployer
    );
    expect(result).toBeOk(Cl.bool(true));
  });

  it("fails with err-exceeds-max-per-tx (u104) when amount > max-per-tx", () => {
    const { deployer, wallet1 } = getAccounts();
    const { result } = simnet.callReadOnlyFn(
      "flux-registry",
      "check-policy",
      [Cl.stringAscii("agent-check"), Cl.uint(ONE_USDCX), Cl.principal(wallet1)],
      deployer
    );
    expect(result).toBeErr(Cl.uint(104));
  });

  it("fails with err-agent-paused (u102) when agent is paused", () => {
    const { deployer, wallet1 } = getAccounts();
    simnet.callPublicFn(
      "flux-registry",
      "pause-agent",
      [Cl.stringAscii("agent-check")],
      deployer
    );
    const { result } = simnet.callReadOnlyFn(
      "flux-registry",
      "check-policy",
      [Cl.stringAscii("agent-check"), Cl.uint(ONE_USDCX / 20n), Cl.principal(wallet1)],
      deployer
    );
    expect(result).toBeErr(Cl.uint(102));
  });

  it("fails with err-insufficient-balance (u103) when balance too low", () => {
    const { deployer, wallet1 } = getAccounts();
    // Agent has 5 USDCx, max-per-tx is 0.1 USDCx, try to check 0.05 but drain balance first
    simnet.callPublicFn(
      "flux-registry",
      "withdraw-funds",
      [Cl.stringAscii("agent-check"), Cl.uint(ONE_USDCX * 5n)],
      deployer
    );
    const { result } = simnet.callReadOnlyFn(
      "flux-registry",
      "check-policy",
      [Cl.stringAscii("agent-check"), Cl.uint(ONE_USDCX / 20n), Cl.principal(wallet1)],
      deployer
    );
    expect(result).toBeErr(Cl.uint(103));
  });
});

describe("flux-registry: deduct-balance authorization", () => {
  it("fails with err-unauthorized (u107) when called directly (not from escrow)", () => {
    const { deployer, wallet1 } = getAccounts();
    registerAgent("agent-deduct", ONE_USDCX / 10n, ONE_USDCX, deployer);

    const { result } = simnet.callPublicFn(
      "flux-registry",
      "deduct-balance",
      [Cl.stringAscii("agent-deduct"), Cl.uint(ONE_USDCX / 100n), Cl.principal(wallet1)],
      deployer
    );
    expect(result).toBeErr(Cl.uint(107));
  });
});
