# SatisResolve: Decentralized Satisfaction Referral Platform

## Overview

**SatisResolve** is a Web3 project built on the Stacks blockchain using Clarity smart contracts. It addresses real-world problems in the gig economy and service-based marketplaces, such as unresolved disputes leading to eroded trust, poor user retention, and inefficient community building. Traditional platforms (e.g., Upwork, Fiverr) often penalize disputes without incentivizing positive resolutions, resulting in negative feedback loops and isolated users.

SatisResolve introduces **crypto-rewarded referral programs** tied to **satisfied resolutions**. Users earn STX or custom tokens for successful referrals only when the referred service or product dispute is resolved positively (via mutual agreement or community arbitration). Rewards encourage honest feedback and promote **virtual shares** (as NFTs representing success stories) or **in-person visits** (community events to build real-world networks). This fosters trust, reduces dispute escalation (solving issues like 30%+ abandonment rates in freelance platforms), and promotes hybrid virtual-physical community engagement.

Key benefits:
- **Solves trust deficits**: Rewards only flow on verified satisfaction, reducing fraud.
- **Boosts retention**: Referrers gain reputation and crypto, while resolved parties share stories to attract more business.
- **Hybrid promotion**: Virtual NFTs for easy social sharing; in-person events for deeper connections.
- **Decentralized & transparent**: All on-chain, auditable via Stacks explorer.

The platform uses 6 core Clarity smart contracts for modularity, security, and scalability. Tokens are handled via SIP-010 fungible tokens (e.g., a custom `SATIS` token for rewards).

## Features

- **Referral Creation**: Users refer services/products with on-chain tracking.
- **Dispute Resolution**: File disputes; resolve via agreement or oracle/arbitration.
- **Satisfaction Verification**: Only positive outcomes trigger rewards.
- **Crypto Rewards**: Distribute STX/SATIS tokens to referrers and resolvers.
- **Virtual Shares**: Mint NFTs for sharing resolution stories (e.g., on social media).
- **In-Person Visits**: Create/track community events tied to resolutions for bonus rewards.
- **Reputation System**: On-chain scores to prioritize trusted users.
- **Governance**: Simple DAO-like voting for arbitration appeals.

## Architecture

SatisResolve leverages Stacks' Bitcoin-anchored security for immutable records. The system uses:
- **Fungible Token**: `SATIS` (SIP-010 compliant) for rewards.
- **NFT Collection**: `ResolveShare` (SIP-009 compliant) for virtual shares.
- **Oracle Integration**: Optional off-chain oracle (e.g., Chainlink on Stacks) for dispute evidence.

### Core Smart Contracts (6 Total)

All contracts are written in Clarity 1.x, deployable via Clarinet dev environment. They interact via traits for composability (e.g., token transfers). High-level pseudocode snippets below; full code in `/contracts/` directory.

1. **UserRegistry** (`user-registry.clar`)
   - Manages user profiles, KYC-lite (on-chain attestations), and reputation scores.
   - Functions: `register-user`, `update-reputation`, `get-profile`.
   - Solves: Identity verification to prevent sybil attacks in referrals.
   - Snippet:
     ```clarity:disable-run
     (define-data-var reputation-map (map principal uint) {})
     (define-public (register-user (user principal))
       (asserts! (is-none (map-get? reputation-map user)) (err u1001))
       (map-insert reputation-map user u1000)  ;; Default rep
       (ok true)
     )
     (define-read-only (get-reputation (user principal))
       (default-to u0 (map-get? reputation-map user))
     )
     ```

2. **ReferralTracker** (`referral-tracker.clar`)
   - Tracks referrals with metadata (referrer, referee, service details).
   - Functions: `create-referral`, `mark-satisfied`, `get-referral-status`.
   - Solves: Linking rewards to verified referrals, reducing ghosting.
   - Snippet:
     ```clarity
     (define-data-var referrals (list {referrer: principal, referee: principal, status: (string-ascii 20), timestamp: uint}) {})
     (define-public (create-referral (referee principal) (service (string-ascii 100)))
       (let ((new-ref {referrer: tx-sender, referee: referee, status: "pending", timestamp: block-height}))
         (var-set referrals (unwrap! (as-max-len? (append (var-get referrals) new-ref) u1000) (err u1002)))
         (ok new-ref)
       )
     )
     ```

3. **DisputeResolver** (`dispute-resolver.clar`)
   - Handles dispute filing, resolution voting, and satisfaction certification.
   - Functions: `file-dispute`, `resolve-dispute`, `vote-on-resolution`.
   - Solves: Democratized arbitration to cut legal costs (e.g., 50%+ savings vs. courts).
   - Integrates with UserRegistry for voter eligibility.
   - Snippet:
     ```clarity
     (define-data-var disputes (map uint {status: (string-ascii 20), votes-yes: uint, votes-no: uint}) {})
     (define-public (file-dispute (ref-id uint) (description (string-ascii 200)))
       (asserts! (is-eq (get-status ref-id) "referred") (err u1003))  ;; From ReferralTracker trait
       (let ((dispute-id (+ (length (var-get disputes)) u1)))
         (map-insert disputes dispute-id {status: "open", votes-yes: u0, votes-no: u0})
         (ok dispute-id)
       )
     )
     (define-public (vote-on-resolution (dispute-id uint) (vote bool))
       (let ((user-rep (get-reputation tx-sender)))  ;; Weighted vote by rep
         (if vote
           (map-set disputes dispute-id {votes-yes: (+ (get votes-yes) user-rep), ...})
           ...
         )
         (ok true)
       )
     )
     ```

4. **RewardDistributor** (`reward-distributor.clar`)
   - Distributes crypto rewards (STX/SATIS) post-satisfaction.
   - Functions: `claim-reward`, `distribute-batch`.
   - Solves: Incentivizing resolutions with immediate, transparent payouts.
   - Uses SIP-010 trait for token transfers.
   - Snippet:
     ```clarity
     (define-constant reward-pool u1000000)  ;; In SATIS micro-units
     (define-public (claim-reward (ref-id uint))
       (asserts! (is-eq (get-status ref-id) "satisfied") (err u1004))
       (let ((reward-amount u100))  ;; Dynamic based on rep
         (try! (contract-call? .satis-token transfer reward-amount tx-sender (as-contract tx-sender) none))
         (ok reward-amount)
       )
     )
     ```

5. **ShareNFT** (`share-nft.clar`)
   - Mints NFTs for virtual shares of resolution stories (metadata includes story URI).
   - Functions: `mint-share`, `burn-share`, `get-nft-metadata`.
   - Solves: Viral promotion of positive outcomes, turning users into advocates.
   - SIP-009 compliant.
   - Snippet:
     ```clarity
     (impl-trait 'SP2PABAF9FTAJYNFZH93XENAJ8FVY99RRM50D2JG9.nft-trait.nft-trait)
     (define-data-var last-token-id uint u0)
     (define-map token-uri uint (string-ascii 100))
     (define-public (mint-share (story-uri (string-ascii 100)))
       (let ((token-id (+ (var-get last-token-id) u1)))
         (var-set last-token-id token-id)
         (map-insert token-uri token-id story-uri)
         (nft-mint? share-nft token-id tx-sender)  ;; SIP-009 mint
       )
     )
     ```

6. **EventOrganizer** (`event-organizer.clar`)
   - Manages in-person visit events linked to resolutions (e.g., meetups for bonus rewards).
   - Functions: `create-event`, `join-event`, `claim-event-reward`.
   - Solves: Bridging online disputes to offline trust-building, combating isolation in remote work.
   - Integrates with DisputeResolver for eligibility.
   - Snippet:
     ```clarity
     (define-data-var events (list {id: uint, host: principal, location: (string-ascii 100), attendees: uint, linked-res: uint}) {})
     (define-public (create-event (location (string-ascii 100)) (linked-res uint))
       (asserts! (is-eq (get-status linked-res) "satisfied") (err u1005))
       (let ((new-event {id: (+ (length (var-get events)) u1), host: tx-sender, location: location, attendees: u0, linked-res: linked-res}))
         (var-set events (unwrap! (as-max-len? (append (var-get events) new-event) u50) (err u1006)))
         (ok new-event)
       )
     )
     (define-public (join-event (event-id uint))
       (let ((event (get-event-by-id event-id)))
         (asserts! (> (get-reputation tx-sender) u500) (err u1007))
         (map-set events event-id {attendees: (+ (get attendees) u1), ...})
         (ok true)
       )
     )
     ```

### Contract Interactions
- **Flow**: User registers → Creates referral → Dispute filed/resolved → Satisfaction triggers reward + NFT mint + optional event.
- **Traits**: All contracts expose traits for cross-calls (e.g., `get-status` from ReferralTracker used in DisputeResolver).
- **Security**: Uses `asserts!` for invariants, access controls via `tx-sender`, and principal maps to prevent reentrancy.

## Tech Stack
- **Blockchain**: Stacks (Clarity smart contracts).
- **Frontend**: React + Stacks.js for wallet integration (Hiro wallet).
- **Backend**: Optional microservices for oracles (Node.js).
- **Tokens**: Custom SATIS (fungible), ResolveShare (NFT).
- **Dev Tools**: Clarinet for testing, Hiro CLI for deployment.

## Installation & Setup

1. **Prerequisites**:
   - Rust & Cargo (for Stacks dev).
   - Node.js 18+.
   - Clarinet CLI: `cargo install clarinet`.

2. **Clone & Install**:
   ```
   git clone <this-repo>
   cd satisresolve
   npm install  # For frontend
   clarinet integrate  # Test contracts
   ```

3. **Deploy Contracts**:
   - Edit `Clarity.toml` for network (devnet/mainnet).
   - Run `clarinet deploy`.
   - Fund deployer with STX via faucet (devnet).

4. **Run Locally**:
   - `clarinet develop`: Starts local Stacks node.
   - `npm start`: Launches frontend at `localhost:3000`.

5. **Testing**:
   - Unit tests in `/tests/` using Clarinet.
   - Example: `clarinet test --name user-registry`.
   - Integration: Simulate full flow (referral → dispute → reward).

## Usage Example

1. Alice registers and refers Bob to a freelance designer.
2. Bob files a minor dispute; they resolve it mutually.
3. Satisfaction certified → Alice claims 100 SATIS; mints NFT share with story.
4. Bob creates an in-person meetup event; joiners get bonus rewards.

## Roadmap
- **v1.0**: Core contracts + MVP frontend.
- **v1.1**: Oracle integration for evidence.
- **v2.0**: Full DAO governance.

## Contributing
Fork, PR to `main`. Follow Clarity style guide. Tests required.

## License
MIT. See `/LICENSE`.