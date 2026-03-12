import { describe, it, expect, beforeEach } from "vitest";
import { Cl } from "@stacks/transactions";

// 0.001 sBTC = 100,000 satoshis (minimum stake)
const MIN_STAKE = 100_000n;
const ONE_SBTC = 100_000_000n;

function getAccounts() {
  const accounts = simnet.getAccounts();
  const deployer = accounts.get("deployer")!;
  const wallet1 = accounts.get("wallet_1")!;
  const wallet2 = accounts.get("wallet_2")!;
  return { deployer, wallet1, wallet2 };
}

function mintSbtc(recipient: string, amount: bigint) {
  return simnet.callPublicFn(
    "mock-sbtc",
    "mint",
    [Cl.uint(amount), Cl.principal(recipient)],
    simnet.getAccounts().get("deployer")!
  );
}

function registerVendor(caller: string, stake: bigint = MIN_STAKE) {
  return simnet.callPublicFn(
    "flux-vendor",
    "register-vendor",
    [
      Cl.stringAscii("Test Vendor"),
      Cl.stringAscii("https://api.testvendor.com"),
      Cl.uint(stake),
    ],
    caller
  );
}

// ---- Tests ----

describe("flux-vendor: register-vendor", () => {
  beforeEach(() => {
    const { wallet1 } = getAccounts();
    mintSbtc(wallet1, ONE_SBTC);
  });

  it("registers with sufficient sBTC stake", () => {
    const { wallet1 } = getAccounts();
    const { result } = registerVendor(wallet1, MIN_STAKE);
    expect(result).toBeOk(Cl.bool(true));

    const { result: vendorResult } = simnet.callReadOnlyFn(
      "flux-vendor",
      "get-vendor",
      [Cl.principal(wallet1)],
      wallet1
    );
    // verify the returned optional contains a tuple (i.e., vendor exists)
    expect(vendorResult.type).toBe('some'); // ClarityType.OptionalSome
  });

  it("fails with err-insufficient-stake (u302) when below MIN_STAKE", () => {
    const { wallet1 } = getAccounts();
    const { result } = registerVendor(wallet1, MIN_STAKE - 1n);
    expect(result).toBeErr(Cl.uint(302));
  });

  it("fails with err-already-registered (u301) on duplicate registration", () => {
    const { wallet1 } = getAccounts();
    registerVendor(wallet1, MIN_STAKE);
    const { result } = registerVendor(wallet1, MIN_STAKE);
    expect(result).toBeErr(Cl.uint(301));
  });
});

describe("flux-vendor: is-verified", () => {
  beforeEach(() => {
    const { wallet1 } = getAccounts();
    mintSbtc(wallet1, ONE_SBTC);
  });

  it("returns true for a registered vendor with sufficient stake", () => {
    const { wallet1, deployer } = getAccounts();
    registerVendor(wallet1, MIN_STAKE);

    const { result } = simnet.callReadOnlyFn(
      "flux-vendor",
      "is-verified",
      [Cl.principal(wallet1)],
      deployer
    );
    expect(result).toBeBool(true);
  });

  it("returns false for a non-registered address", () => {
    const { wallet2, deployer } = getAccounts();
    const { result } = simnet.callReadOnlyFn(
      "flux-vendor",
      "is-verified",
      [Cl.principal(wallet2)],
      deployer
    );
    expect(result).toBeBool(false);
  });

  it("returns false after vendor begins unbonding", () => {
    const { wallet1, deployer } = getAccounts();
    registerVendor(wallet1, MIN_STAKE);

    simnet.callPublicFn("flux-vendor", "begin-unbonding", [], wallet1);

    const { result } = simnet.callReadOnlyFn(
      "flux-vendor",
      "is-verified",
      [Cl.principal(wallet1)],
      deployer
    );
    expect(result).toBeBool(false);
  });
});

describe("flux-vendor: add-stake", () => {
  beforeEach(() => {
    const { wallet1 } = getAccounts();
    mintSbtc(wallet1, ONE_SBTC);
    registerVendor(wallet1, MIN_STAKE);
  });

  it("increases sBTC stake successfully", () => {
    const { wallet1 } = getAccounts();
    const { result } = simnet.callPublicFn(
      "flux-vendor",
      "add-stake",
      [Cl.uint(MIN_STAKE)],
      wallet1
    );
    expect(result).toBeOk(Cl.bool(true));
  });
});

describe("flux-vendor: unbonding and withdraw-stake", () => {
  beforeEach(() => {
    const { wallet1 } = getAccounts();
    mintSbtc(wallet1, ONE_SBTC);
    registerVendor(wallet1, MIN_STAKE);
  });

  it("begin-unbonding succeeds for registered vendor", () => {
    const { wallet1 } = getAccounts();
    const { result } = simnet.callPublicFn("flux-vendor", "begin-unbonding", [], wallet1);
    expect(result).toBeOk(Cl.bool(true));
  });

  it("fails with err-already-unbonding (u304) on second begin-unbonding call", () => {
    const { wallet1 } = getAccounts();
    simnet.callPublicFn("flux-vendor", "begin-unbonding", [], wallet1);
    const { result } = simnet.callPublicFn("flux-vendor", "begin-unbonding", [], wallet1);
    expect(result).toBeErr(Cl.uint(304));
  });

  it("fails with err-unbonding-not-done (u305) when withdrawing before period ends", () => {
    const { wallet1 } = getAccounts();
    simnet.callPublicFn("flux-vendor", "begin-unbonding", [], wallet1);
    const { result } = simnet.callPublicFn("flux-vendor", "withdraw-stake", [], wallet1);
    expect(result).toBeErr(Cl.uint(305));
  });

  it("succeeds with withdraw-stake after unbonding period (1008 blocks)", () => {
    const { wallet1 } = getAccounts();
    simnet.callPublicFn("flux-vendor", "begin-unbonding", [], wallet1);

    // Mine past the 1008-block unbonding period
    simnet.mineEmptyBlocks(1009);

    const { result } = simnet.callPublicFn("flux-vendor", "withdraw-stake", [], wallet1);
    expect(result).toBeOk(Cl.uint(MIN_STAKE));
  });
});

describe("flux-vendor: increment-dispute authorization", () => {
  beforeEach(() => {
    const { wallet1 } = getAccounts();
    mintSbtc(wallet1, ONE_SBTC);
    registerVendor(wallet1, MIN_STAKE);
  });

  it("fails with err-unauthorized (u307) when called directly (not from escrow)", () => {
    const { deployer, wallet1 } = getAccounts();
    const { result } = simnet.callPublicFn(
      "flux-vendor",
      "increment-dispute",
      [Cl.principal(wallet1)],
      deployer
    );
    expect(result).toBeErr(Cl.uint(307));
  });
});
