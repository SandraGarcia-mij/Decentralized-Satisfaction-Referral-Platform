// tests/reward-distributor.test.ts
import { describe, it, expect, beforeEach } from "vitest";

type RewardStatus = 0 | 1 | 2 | 3;
type Reward = {
  referralId: bigint;
  referrer: string;
  referee: string;
  amount: bigint;
  status: RewardStatus;
  createdAt: bigint;
  expiresAt: bigint;
  proofHash: Buffer;
  claimedAt?: bigint;
};

type ReferrerStats = {
  totalRewards: bigint;
  successfulReferrals: bigint;
  pendingRewards: bigint;
  claimedRewards: bigint;
};

class RewardDistributorMock {
  owner = "ST1OWNER";
  caller = "ST1CALLER";
  blockHeight = 100n;
  nonce = 0n;
  poolLocked = false;
  totalDistributed = 0n;
  defaultReward = 50_000_000n;
  rewards = new Map<bigint, Reward>();
  referrerStats = new Map<string, ReferrerStats>();
  referralIndex = new Map<bigint, bigint>();
  stxTransfers: { amount: bigint; from: string; to: string }[] = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.caller = "ST1CALLER";
    this.blockHeight = 100n;
    this.nonce = 0n;
    this.poolLocked = false;
    this.totalDistributed = 0n;
    this.rewards.clear();
    this.referrerStats.clear();
    this.referralIndex.clear();
    this.stxTransfers = [];
  }

  private assertOwner() {
    if (this.caller !== this.owner) throw new Error("100");
  }

  private assertNotLocked() {
    if (this.poolLocked) throw new Error("106");
  }

  createReward(
    referralId: bigint,
    referrer: string,
    referee: string,
    amount: bigint,
    expiresIn: bigint,
    proofHash: Buffer
  ): bigint {
    this.assertOwner();
    if (amount <= 0n) throw new Error("104");
    if (referrer === referee) throw new Error("105");
    if (expiresIn <= 0n) throw new Error("104");

    const rewardId = this.nonce++;
    const expiresAt = this.blockHeight + expiresIn;

    this.rewards.set(rewardId, {
      referralId,
      referrer,
      referee,
      amount,
      status: 1,
      createdAt: this.blockHeight,
      expiresAt,
      proofHash,
    });

    this.referralIndex.set(referralId, rewardId);
    this.updatePending(referrer, amount);
    return rewardId;
  }

  claimReward(rewardId: bigint): bigint {
    const reward = this.rewards.get(rewardId);
    if (!reward) throw new Error("101");
    if (reward.status !== 1) throw new Error("107");
    if (this.caller !== reward.referrer && this.caller !== this.owner) throw new Error("100");
    if (this.blockHeight > reward.expiresAt) throw new Error("110");
    this.assertNotLocked();

    reward.status = 2;
    reward.claimedAt = this.blockHeight;
    this.totalDistributed += reward.amount;

    this.stxTransfers.push({
      amount: reward.amount,
      from: "contract",
      to: reward.referrer,
    });

    this.updateClaimed(reward.referrer, reward.amount);
    return reward.amount;
  }

  cancelReward(rewardId: bigint): boolean {
    this.assertOwner();
    const reward = this.rewards.get(rewardId);
    if (!reward) throw new Error("101");
    if (reward.status !== 1) throw new Error("107");

    reward.status = 3;
    this.updateCancelled(reward.referrer, reward.amount);
    return true;
  }

  lockPool(): boolean {
    this.assertOwner();
    this.poolLocked = true;
    return true;
  }

  unlockPool(): boolean {
    this.assertOwner();
    this.poolLocked = false;
    return true;
  }

  setDefaultRewardAmount(amount: bigint): boolean {
    this.assertOwner();
    if (amount <= 0n) throw new Error("104");
    this.defaultReward = amount;
    return true;
  }

  getReward(rewardId: bigint): Reward | undefined {
    return this.rewards.get(rewardId);
  }

  getReferrerStats(referrer: string): ReferrerStats {
    return (
      this.referrerStats.get(referrer) ?? {
        totalRewards: 0n,
        successfulReferrals: 0n,
        pendingRewards: 0n,
        claimedRewards: 0n,
      }
    );
  }

  private updatePending(referrer: string, amount: bigint) {
    const stats = this.getReferrerStats(referrer);
    this.referrerStats.set(referrer, {
      ...stats,
      totalRewards: stats.totalRewards + amount,
      pendingRewards: stats.pendingRewards + amount,
    });
  }

  private updateClaimed(referrer: string, amount: bigint) {
    const stats = this.getReferrerStats(referrer);
    this.referrerStats.set(referrer, {
      ...stats,
      successfulReferrals: stats.successfulReferrals + 1n,
      pendingRewards: stats.pendingRewards - amount,
      claimedRewards: stats.claimedRewards + amount,
    });
  }

  private updateCancelled(referrer: string, amount: bigint) {
    const stats = this.getReferrerStats(referrer);
    this.referrerStats.set(referrer, {
      ...stats,
      pendingRewards: stats.pendingRewards - amount,
    });
  }
}

describe("reward-distributor.clar", () => {
  let mock: RewardDistributorMock;

  beforeEach(() => {
    mock = new RewardDistributorMock();
    mock.reset();
    mock.caller = mock.owner;
  });

  it("creates a reward successfully", () => {
    const id = mock.createReward(
      1n,
      "ST1REFERRER",
      "ST2REFEREE",
      25_000_000n,
      1000n,
      Buffer.alloc(32, 1)
    );
    expect(id).toBe(0n);

    const reward = mock.getReward(0n);
    expect(reward?.referrer).toBe("ST1REFERRER");
    expect(reward?.amount).toBe(25_000_000n);
    expect(reward?.status).toBe(1);
  });

  it("allows referrer to claim reward", () => {
    mock.createReward(10n, "ST1REFERRER", "ST2REFEREE", 30_000_000n, 500n, Buffer.alloc(32, 2));
    mock.caller = "ST1REFERRER";
    mock.blockHeight = 150n;

    const claimed = mock.claimReward(0n);
    expect(claimed).toBe(30_000_000n);

    const reward = mock.getReward(0n);
    expect(reward?.status).toBe(2);
    expect(reward?.claimedAt).toBe(150n);

    expect(mock.stxTransfers).toContainEqual({
      amount: 30_000_000n,
      from: "contract",
      to: "ST1REFERRER",
    });
  });

  it("prevents double claiming", () => {
    mock.createReward(20n, "ST1REFERRER", "ST2REFEREE", 10_000_000n, 500n, Buffer.alloc(32, 3));
    mock.caller = "ST1REFERRER";
    mock.claimReward(0n);

    expect(() => mock.claimReward(0n)).toThrow("107");
  });

  it("expires rewards after deadline", () => {
    mock.createReward(30n, "ST1REFERRER", "ST2REFEREE", 15_000_000n, 100n, Buffer.alloc(32, 4));
    mock.caller = "ST1REFERRER";
    mock.blockHeight = 1000n;

    expect(() => mock.claimReward(0n)).toThrow("110");
  });

  it("locks and unlocks reward pool", () => {
    mock.lockPool();
    mock.createReward(40n, "ST1REFERRER", "ST2REFEREE", 20_000_000n, 500n, Buffer.alloc(32, 5));
    mock.caller = "ST1REFERRER";

    expect(() => mock.claimReward(0n)).toThrow("106");

    mock.caller = mock.owner;
    mock.unlockPool();
    mock.caller = "ST1REFERRER";
    mock.claimReward(0n);
  });

  it("tracks referrer statistics accurately", () => {
    mock.createReward(50n, "ST1REFERRER", "ST2A", 10_000_000n, 1000n, Buffer.alloc(32, 6));
    mock.createReward(51n, "ST1REFERRER", "ST2B", 20_000_000n, 1000n, Buffer.alloc(32, 7));

    mock.caller = "ST1REFERRER";
    mock.claimReward(0n);

    const stats = mock.getReferrerStats("ST1REFERRER");
    expect(stats.totalRewards).toBe(30_000_000n);
    expect(stats.successfulReferrals).toBe(1n);
    expect(stats.pendingRewards).toBe(20_000_000n);
    expect(stats.claimedRewards).toBe(10_000_000n);
  });

  it("cancels unclaimed rewards", () => {
    mock.createReward(60n, "ST1REFERRER", "ST2C", 40_000_000n, 1000n, Buffer.alloc(32, 8));
    mock.cancelReward(0n);

    const reward = mock.getReward(0n);
    expect(reward?.status).toBe(3);

    const stats = mock.getReferrerStats("ST1REFERRER");
    expect(stats.pendingRewards).toBe(0n);
  });

  it("only owner can create rewards", () => {
    mock.caller = "ST1HACKER";
    expect(() =>
      mock.createReward(70n, "ST1A", "ST1B", 10_000_000n, 100n, Buffer.alloc(32, 9))
    ).toThrow("100");
  });

  it("updates default reward amount", () => {
    mock.setDefaultRewardAmount(75_000_000n);
    expect(mock.defaultReward).toBe(75_000_000n);
  });
});