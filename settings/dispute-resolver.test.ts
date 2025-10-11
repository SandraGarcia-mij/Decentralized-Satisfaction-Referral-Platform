import { describe, it, expect, beforeEach } from "vitest";
import { ClarityValue, cvToValue, stringAsciiCV, uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 1000;
const ERR_INVALID_REF_ID = 1001;
const ERR_INVALID_DESCRIPTION = 1002;
const ERR_DISPUTE_ALREADY_EXISTS = 1003;
const ERR_DISPUTE_NOT_FOUND = 1004;
const ERR_INVALID_STATUS = 1005;
const ERR_VOTING_CLOSED = 1006;
const ERR_INSUFFICIENT_REPUTATION = 1007;
const ERR_INVALID_VOTE = 1008;
const ERR_INVALID_RESOLUTION_TYPE = 1009;
const ERR_INVALID_ARBITRATION_FEE = 1010;
const ERR_INVALID_VOTING_PERIOD = 1011;
const ERR_INVALID_THRESHOLD = 1012;
const ERR_MAX_DISPUTES_EXCEEDED = 1013;
const ERR_INVALID_EVIDENCE_URI = 1014;
const ERR_INVALID_PARTY = 1015;
const ERR_ALREADY_VOTED = 1016;
const ERR_INVALID_TIMESTAMP = 1017;
const ERR_AUTHORITY_NOT_VERIFIED = 1018;
const ERR_INVALID_MIN_REPUTATION = 1019;
const ERR_INVALID_MAX_VOTES = 1020;
const ERR_DISPUTE_UPDATE_NOT_ALLOWED = 1021;
const ERR_INVALID_UPDATE_PARAM = 1022;

interface Dispute {
  refId: number;
  description: string;
  status: string;
  timestamp: number;
  initiator: string;
  respondent: string;
  votesYes: number;
  votesNo: number;
  totalVotes: number;
  evidenceUri: string;
  resolutionType: string;
  endTime: number;
  resolved: boolean;
  winner: string | null;
}

interface DisputeUpdate {
  updateDescription: string;
  updateTimestamp: number;
  updater: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class MockReferralTracker {
  statuses: Map<number, string> = new Map();
  satisfied: Set<number> = new Set();

  getStatus(refId: number): Result<string> {
    const status = this.statuses.get(refId);
    return status ? { ok: true, value: status } : { ok: false, value: 0 };
  }

  markSatisfied(refId: number): Result<boolean> {
    this.satisfied.add(refId);
    return { ok: true, value: true };
  }
}

class MockUserRegistry {
  reputations: Map<string, number> = new Map();

  getReputation(principal: string): Result<number> {
    const rep = this.reputations.get(principal);
    return rep !== undefined ? { ok: true, value: rep } : { ok: false, value: 0 };
  }
}

class DisputeResolverMock {
  state: {
    nextDisputeId: number;
    maxDisputes: number;
    arbitrationFee: number;
    authorityContract: string | null;
    votingPeriod: number;
    resolutionThreshold: number;
    minReputationToVote: number;
    disputes: Map<number, Dispute>;
    disputeVotes: Map<string, boolean>;
    disputeUpdates: Map<number, DisputeUpdate>;
  } = {
    nextDisputeId: 0,
    maxDisputes: 10000,
    arbitrationFee: 500,
    authorityContract: null,
    votingPeriod: 144,
    resolutionThreshold: 51,
    minReputationToVote: 500,
    disputes: new Map(),
    disputeVotes: new Map(),
    disputeUpdates: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1INITIATOR";
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextDisputeId: 0,
      maxDisputes: 10000,
      arbitrationFee: 500,
      authorityContract: null,
      votingPeriod: 144,
      resolutionThreshold: 51,
      minReputationToVote: 500,
      disputes: new Map(),
      disputeVotes: new Map(),
      disputeUpdates: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1INITIATOR";
    this.stxTransfers = [];
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (this.state.authorityContract !== null) {
      return { ok: false, value: false };
    }
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setArbitrationFee(newFee: number): Result<boolean> {
    if (newFee < 0) return { ok: false, value: false };
    if (!this.state.authorityContract) return { ok: false, value: false };
    this.state.arbitrationFee = newFee;
    return { ok: true, value: true };
  }

  setVotingPeriod(newPeriod: number): Result<boolean> {
    if (newPeriod <= 0 || newPeriod > 1008) return { ok: false, value: false };
    if (!this.state.authorityContract) return { ok: false, value: false };
    this.state.votingPeriod = newPeriod;
    return { ok: true, value: true };
  }

  setResolutionThreshold(newThresh: number): Result<boolean> {
    if (newThresh <= 0 || newThresh > 100) return { ok: false, value: false };
    if (!this.state.authorityContract) return { ok: false, value: false };
    this.state.resolutionThreshold = newThresh;
    return { ok: true, value: true };
  }

  setMinReputationToVote(newMin: number): Result<boolean> {
    if (newMin < 100) return { ok: false, value: false };
    if (!this.state.authorityContract) return { ok: false, value: false };
    this.state.minReputationToVote = newMin;
    return { ok: true, value: true };
  }

  fileDispute(
    refId: number,
    description: string,
    respondent: string,
    evidenceUri: string,
    referralTracker: MockReferralTracker
  ): Result<number> {
    if (this.state.nextDisputeId >= this.state.maxDisputes) return { ok: false, value: ERR_MAX_DISPUTES_EXCEEDED };
    if (refId <= 0) return { ok: false, value: ERR_INVALID_REF_ID };
    if (description.length === 0 || description.length > 200) return { ok: false, value: ERR_INVALID_DESCRIPTION };
    if (respondent === this.caller) return { ok: false, value: ERR_INVALID_PARTY };
    if (evidenceUri.length > 100) return { ok: false, value: ERR_INVALID_EVIDENCE_URI };
    const refStatus = referralTracker.getStatus(refId);
    if (!refStatus.ok || refStatus.value !== "referred") return { ok: false, value: ERR_INVALID_STATUS };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_VERIFIED };

    this.stxTransfers.push({ amount: this.state.arbitrationFee, from: this.caller, to: this.state.authorityContract });

    const id = this.state.nextDisputeId;
    const dispute: Dispute = {
      refId,
      description,
      status: "open",
      timestamp: this.blockHeight,
      initiator: this.caller,
      respondent,
      votesYes: 0,
      votesNo: 0,
      totalVotes: 0,
      evidenceUri,
      resolutionType: "none",
      endTime: this.blockHeight + this.state.votingPeriod,
      resolved: false,
      winner: null,
    };
    this.state.disputes.set(id, dispute);
    this.state.nextDisputeId++;
    return { ok: true, value: id };
  }

  voteOnResolution(
    disputeId: number,
    vote: boolean,
    userRegistry: MockUserRegistry
  ): Result<boolean> {
    const dispute = this.state.disputes.get(disputeId);
    if (!dispute) return { ok: false, value: false };
    if (dispute.status !== "voting") return { ok: false, value: false };
    const userRep = userRegistry.getReputation(this.caller);
    if (!userRep.ok || userRep.value < this.state.minReputationToVote) return { ok: false, value: false };
    const voteKey = `${disputeId}-${this.caller}`;
    if (this.state.disputeVotes.has(voteKey)) return { ok: false, value: false };
    if (this.blockHeight >= dispute.endTime) return { ok: false, value: false };

    this.state.disputeVotes.set(voteKey, vote);
    const newYes = vote ? dispute.votesYes + userRep.value : dispute.votesYes;
    const newNo = vote ? dispute.votesNo : dispute.votesNo + userRep.value;
    const newTotal = dispute.totalVotes + userRep.value;
    this.state.disputes.set(disputeId, { ...dispute, votesYes: newYes, votesNo: newNo, totalVotes: newTotal });
    return { ok: true, value: true };
  }

  resolveDispute(
    disputeId: number,
    isMutual: boolean,
    resolutionType: string,
    referralTracker: MockReferralTracker
  ): Result<boolean> {
    const dispute = this.state.disputes.get(disputeId);
    if (!dispute) return { ok: false, value: false };
    if (this.caller !== dispute.initiator && this.caller !== dispute.respondent) return { ok: false, value: false };
    if (dispute.resolved) return { ok: false, value: false };
    if (!["mutual", "voted", "arbitrated"].includes(resolutionType)) return { ok: false, value: false };

    let winner: string | null = null;
    if (!isMutual) {
      if (dispute.status !== "voting") return { ok: false, value: false };
      if (this.blockHeight < dispute.endTime) return { ok: false, value: false };
      const yesPct = (dispute.votesYes * 100) / dispute.totalVotes;
      winner = yesPct >= this.state.resolutionThreshold ? dispute.initiator : dispute.respondent;
    } else {
      if (dispute.status !== "open") return { ok: false, value: false };
    }

    this.state.disputes.set(disputeId, {
      ...dispute,
      status: "resolved",
      resolutionType,
      resolved: true,
      winner,
    });
    referralTracker.markSatisfied(dispute.refId);
    return { ok: true, value: true };
  }

  startVoting(disputeId: number): Result<boolean> {
    const dispute = this.state.disputes.get(disputeId);
    if (!dispute) return { ok: false, value: false };
    if (this.caller !== dispute.initiator && this.caller !== dispute.respondent) return { ok: false, value: false };
    if (dispute.status !== "open") return { ok: false, value: false };

    this.state.disputes.set(disputeId, {
      ...dispute,
      status: "voting",
      endTime: this.blockHeight + this.state.votingPeriod,
    });
    return { ok: true, value: true };
  }

  updateDisputeDescription(disputeId: number, newDescription: string): Result<boolean> {
    const dispute = this.state.disputes.get(disputeId);
    if (!dispute) return { ok: false, value: false };
    if (this.caller !== dispute.initiator) return { ok: false, value: false };
    if (dispute.resolved) return { ok: false, value: false };
    if (newDescription.length === 0 || newDescription.length > 200) return { ok: false, value: false };

    this.state.disputes.set(disputeId, { ...dispute, description: newDescription });
    this.state.disputeUpdates.set(disputeId, {
      updateDescription: newDescription,
      updateTimestamp: this.blockHeight,
      updater: this.caller,
    });
    return { ok: true, value: true };
  }

  getDisputeCount(): Result<number> {
    return { ok: true, value: this.state.nextDisputeId };
  }

  getDispute(id: number): Dispute | null {
    return this.state.disputes.get(id) || null;
  }
}

describe("DisputeResolver", () => {
  let contract: DisputeResolverMock;
  let referralTracker: MockReferralTracker;
  let userRegistry: MockUserRegistry;

  beforeEach(() => {
    contract = new DisputeResolverMock();
    referralTracker = new MockReferralTracker();
    userRegistry = new MockUserRegistry();
    contract.reset();
  });

  it("sets authority contract successfully", () => {
    const result = contract.setAuthorityContract("ST2AUTH");
    expect(result.ok).toBe(true);
    expect(contract.state.authorityContract).toBe("ST2AUTH");
  });

  it("files a dispute successfully", () => {
    contract.setAuthorityContract("ST2AUTH");
    referralTracker.statuses.set(1, "referred");
    const result = contract.fileDispute(1, "Issue with delivery", "ST3RESPONDENT", "ipfs://evidence", referralTracker);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const dispute = contract.getDispute(0);
    expect(dispute?.refId).toBe(1);
    expect(dispute?.description).toBe("Issue with delivery");
    expect(dispute?.status).toBe("open");
    expect(dispute?.initiator).toBe("ST1INITIATOR");
    expect(dispute?.respondent).toBe("ST3RESPONDENT");
    expect(dispute?.evidenceUri).toBe("ipfs://evidence");
    expect(contract.stxTransfers).toEqual([{ amount: 500, from: "ST1INITIATOR", to: "ST2AUTH" }]);
  });

  it("rejects filing without authority contract", () => {
    referralTracker.statuses.set(1, "referred");
    const result = contract.fileDispute(1, "Issue", "ST3RESPONDENT", "ipfs://evidence", referralTracker);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_NOT_VERIFIED);
  });

  it("rejects invalid ref id", () => {
    contract.setAuthorityContract("ST2AUTH");
    referralTracker.statuses.set(0, "referred");
    const result = contract.fileDispute(0, "Issue", "ST3RESPONDENT", "ipfs://evidence", referralTracker);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_REF_ID);
  });

  it("starts voting successfully", () => {
    contract.setAuthorityContract("ST2AUTH");
    referralTracker.statuses.set(1, "referred");
    contract.fileDispute(1, "Issue", "ST3RESPONDENT", "ipfs://evidence", referralTracker);
    const result = contract.startVoting(0);
    expect(result.ok).toBe(true);
    const dispute = contract.getDispute(0);
    expect(dispute?.status).toBe("voting");
    expect(dispute?.endTime).toBe(144);
  });

  it("rejects starting voting by unauthorized", () => {
    contract.setAuthorityContract("ST2AUTH");
    referralTracker.statuses.set(1, "referred");
    contract.fileDispute(1, "Issue", "ST3RESPONDENT", "ipfs://evidence", referralTracker);
    contract.caller = "ST4UNAUTH";
    const result = contract.startVoting(0);
    expect(result.ok).toBe(false);
  });

  it("casts vote successfully", () => {
    contract.setAuthorityContract("ST2AUTH");
    referralTracker.statuses.set(1, "referred");
    contract.fileDispute(1, "Issue", "ST3RESPONDENT", "ipfs://evidence", referralTracker);
    contract.startVoting(0);
    contract.caller = "ST5VOTER";
    userRegistry.reputations.set("ST5VOTER", 600);
    const result = contract.voteOnResolution(0, true, userRegistry);
    expect(result.ok).toBe(true);
    const dispute = contract.getDispute(0);
    expect(dispute?.votesYes).toBe(600);
    expect(dispute?.totalVotes).toBe(600);
  });

  it("rejects vote with insufficient reputation", () => {
    contract.setAuthorityContract("ST2AUTH");
    referralTracker.statuses.set(1, "referred");
    contract.fileDispute(1, "Issue", "ST3RESPONDENT", "ipfs://evidence", referralTracker);
    contract.startVoting(0);
    contract.caller = "ST5VOTER";
    userRegistry.reputations.set("ST5VOTER", 400);
    const result = contract.voteOnResolution(0, true, userRegistry);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("resolves dispute mutually successfully", () => {
    contract.setAuthorityContract("ST2AUTH");
    referralTracker.statuses.set(1, "referred");
    contract.fileDispute(1, "Issue", "ST3RESPONDENT", "ipfs://evidence", referralTracker);
    const result = contract.resolveDispute(0, true, "mutual", referralTracker);
    expect(result.ok).toBe(true);
    const dispute = contract.getDispute(0);
    expect(dispute?.status).toBe("resolved");
    expect(dispute?.resolved).toBe(true);
    expect(dispute?.resolutionType).toBe("mutual");
    expect(dispute?.winner).toBe(null);
    expect(referralTracker.satisfied.has(1)).toBe(true);
  });

  it("resolves dispute by vote successfully", () => {
    contract.setAuthorityContract("ST2AUTH");
    referralTracker.statuses.set(1, "referred");
    contract.fileDispute(1, "Issue", "ST3RESPONDENT", "ipfs://evidence", referralTracker);
    contract.startVoting(0);
    contract.caller = "ST5VOTER";
    userRegistry.reputations.set("ST5VOTER", 600);
    contract.voteOnResolution(0, true, userRegistry);
    contract.blockHeight = 145;
    contract.caller = "ST1INITIATOR";
    const result = contract.resolveDispute(0, false, "voted", referralTracker);
    expect(result.ok).toBe(true);
    const dispute = contract.getDispute(0);
    expect(dispute?.status).toBe("resolved");
    expect(dispute?.winner).toBe("ST1INITIATOR");
  });

  it("updates dispute description successfully", () => {
    contract.setAuthorityContract("ST2AUTH");
    referralTracker.statuses.set(1, "referred");
    contract.fileDispute(1, "Old Issue", "ST3RESPONDENT", "ipfs://evidence", referralTracker);
    const result = contract.updateDisputeDescription(0, "New Issue");
    expect(result.ok).toBe(true);
    const dispute = contract.getDispute(0);
    expect(dispute?.description).toBe("New Issue");
    const update = contract.state.disputeUpdates.get(0);
    expect(update?.updateDescription).toBe("New Issue");
    expect(update?.updater).toBe("ST1INITIATOR");
  });

  it("rejects update after resolution", () => {
    contract.setAuthorityContract("ST2AUTH");
    referralTracker.statuses.set(1, "referred");
    contract.fileDispute(1, "Issue", "ST3RESPONDENT", "ipfs://evidence", referralTracker);
    contract.resolveDispute(0, true, "mutual", referralTracker);
    const result = contract.updateDisputeDescription(0, "New Issue");
    expect(result.ok).toBe(false);
  });

  it("returns correct dispute count", () => {
    contract.setAuthorityContract("ST2AUTH");
    referralTracker.statuses.set(1, "referred");
    contract.fileDispute(1, "Issue1", "ST3RESPONDENT", "ipfs://evidence1", referralTracker);
    referralTracker.statuses.set(2, "referred");
    contract.fileDispute(2, "Issue2", "ST4RESPONDENT", "ipfs://evidence2", referralTracker);
    const result = contract.getDisputeCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("parses dispute parameters with Clarity types", () => {
    const desc = stringAsciiCV("Test Dispute");
    const refId = uintCV(1);
    expect(cvToValue(desc)).toBe("Test Dispute");
    expect(cvToValue(refId)).toEqual(BigInt(1));
  });

  it("rejects filing with max disputes exceeded", () => {
    contract.setAuthorityContract("ST2AUTH");
    contract.state.maxDisputes = 1;
    referralTracker.statuses.set(1, "referred");
    contract.fileDispute(1, "Issue", "ST3RESPONDENT", "ipfs://evidence", referralTracker);
    referralTracker.statuses.set(2, "referred");
    const result = contract.fileDispute(2, "Issue2", "ST4RESPONDENT", "ipfs://evidence2", referralTracker);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_DISPUTES_EXCEEDED);
  });

  it("sets arbitration fee successfully", () => {
    contract.setAuthorityContract("ST2AUTH");
    const result = contract.setArbitrationFee(1000);
    expect(result.ok).toBe(true);
    expect(contract.state.arbitrationFee).toBe(1000);
  });

  it("rejects invalid arbitration fee", () => {
    contract.setAuthorityContract("ST2AUTH");
    const result = contract.setArbitrationFee(-1);
    expect(result.ok).toBe(false);
  });

  it("sets voting period successfully", () => {
    contract.setAuthorityContract("ST2AUTH");
    const result = contract.setVotingPeriod(288);
    expect(result.ok).toBe(true);
    expect(contract.state.votingPeriod).toBe(288);
  });

  it("rejects invalid voting period", () => {
    contract.setAuthorityContract("ST2AUTH");
    const result = contract.setVotingPeriod(0);
    expect(result.ok).toBe(false);
  });

  it("sets resolution threshold successfully", () => {
    contract.setAuthorityContract("ST2AUTH");
    const result = contract.setResolutionThreshold(60);
    expect(result.ok).toBe(true);
    expect(contract.state.resolutionThreshold).toBe(60);
  });

  it("rejects invalid threshold", () => {
    contract.setAuthorityContract("ST2AUTH");
    const result = contract.setResolutionThreshold(101);
    expect(result.ok).toBe(false);
  });

  it("sets min reputation successfully", () => {
    contract.setAuthorityContract("ST2AUTH");
    const result = contract.setMinReputationToVote(600);
    expect(result.ok).toBe(true);
    expect(contract.state.minReputationToVote).toBe(600);
  });

  it("rejects invalid min reputation", () => {
    contract.setAuthorityContract("ST2AUTH");
    const result = contract.setMinReputationToVote(50);
    expect(result.ok).toBe(false);
  });
});