;; reward-distributor.clar
(define-constant CONTRACT-OWNER tx-sender)

(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-REWARD-NOT-FOUND u101)
(define-constant ERR-ALREADY-CLAIMED u102)
(define-constant ERR-INSUFFICIENT-BALANCE u103)
(define-constant ERR-INVALID-AMOUNT u104)
(define-constant ERR-INVALID-RECIPIENT u105)
(define-constant ERR-POOL-LOCKED u106)
(define-constant ERR-INVALID-STATUS u107)
(define-constant ERR-TOKEN-TRANSFER-FAILED u108)
(define-constant ERR-INVALID-REFERRAL u109)
(define-constant ERR-EXPIRED u110)

(define-constant STATUS-PENDING u0)
(define-constant STATUS-CLAIMABLE u1)
(define-constant STATUS-CLAIMED u2)
(define-constant STATUS-CANCELLED u3)

(define-data-var reward-nonce uint u0)
(define-data-var pool-locked bool false)
(define-data-var total-rewards-distributed uint u0)
(define-data-var default-reward-amount uint u50000000) ;; 50 STX in microSTX

(define-map rewards
  uint
  {
    referral-id: uint,
    referrer: principal,
    referee: principal,
    amount: uint,
    status: uint,
    created-at: uint,
    expires-at: uint,
    proof-hash: (buff 32),
    claimed-at: (optional uint)
  }
)

(define-map referrer-stats
  principal
  {
    total-rewards: uint,
    successful-referrals: uint,
    pending-rewards: uint,
    claimed-rewards: uint
  }
)

(define-map referral-index
  uint
  uint
)

(define-read-only (get-reward (reward-id uint))
  (map-get? rewards reward-id)
)

(define-read-only (get-referrer-stats (referrer principal))
  (default-to 
    { total-rewards: u0, successful-referrals: u0, pending-rewards: u0, claimed-rewards: u0 }
    (map-get? referrer-stats referrer)
  )
)

(define-read-only (get-next-reward-id)
  (var-get reward-nonce)
)

(define-read-only (is-pool-locked)
  (var-get pool-locked)
)

(define-public (create-reward
    (referral-id uint)
    (referrer principal)
    (referee principal)
    (amount uint)
    (expires-in-blocks uint)
    (proof-hash (buff 32))
  )
  (let (
    (reward-id (var-get reward-nonce))
    (expires-at (+ block-height expires-in-blocks))
  )
    (asserts! (is-eq tx-sender CONTRACT-OWNER) (err ERR-NOT-AUTHORIZED))
    (asserts! (> amount u0) (err ERR-INVALID-AMOUNT))
    (asserts! (not (is-eq referrer referee)) (err ERR-INVALID-RECIPIENT))
    (asserts! (> expires-in-blocks u0) (err ERR-INVALID-AMOUNT))
    (map-set rewards reward-id
      {
        referral-id: referral-id,
        referrer: referrer,
        referee: referee,
        amount: amount,
        status: STATUS-CLAIMABLE,
        created-at: block-height,
        expires-at: expires-at,
        proof-hash: proof-hash,
        claimed-at: none
      }
    )
    (map-set referral-index referral-id reward-id)
    (var-set reward-nonce (+ reward-id u1))
    (try! (update-referrer-pending referrer amount))
    (ok reward-id)
  )
)

(define-public (claim-reward (reward-id uint))
  (let (
    (reward (unwrap! (map-get? rewards reward-id) (err ERR-REWARD-NOT-FOUND)))
    (current-status (get status reward))
    (referrer (get referrer reward))
    (amount (get amount reward))
  )
    (asserts! (is-eq current-status STATUS-CLAIMABLE) (err ERR-INVALID-STATUS))
    (asserts! (or (is-eq tx-sender referrer) (is-eq tx-sender CONTRACT-OWNER)) (err ERR-NOT-AUTHORIZED))
    (asserts! (<= block-height (get expires-at reward)) (err ERR-EXPIRED))
    (asserts! (not (var-get pool-locked)) (err ERR-POOL-LOCKED))
    (try! (as-contract (stx-transfer? amount tx-sender referrer)))
    (map-set rewards reward-id
      (merge reward
        {
          status: STATUS-CLAIMED,
          claimed-at: (some block-height)
        }
      )
    )
    (var-set total-rewards-distributed (+ (var-get total-rewards-distributed) amount))
    (try! (update-referrer-claimed referrer amount))
    (ok amount)
  )
)

(define-public (cancel-reward (reward-id uint))
  (let (
    (reward (unwrap! (map-get? rewards reward-id) (err ERR-REWARD-NOT-FOUND)))
    (current-status (get status reward))
    (referrer (get referrer reward))
    (amount (get amount reward))
  )
    (asserts! (is-eq tx-sender CONTRACT-OWNER) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-eq current-status STATUS-CLAIMABLE) (err ERR-INVALID-STATUS))
    (map-set rewards reward-id
      (merge reward { status: STATUS-CANCELLED })
    )
    (try! (update-referrer-cancelled referrer amount))
    (ok true)
  )
)

(define-public (lock-pool)
  (begin
    (asserts! (is-eq tx-sender CONTRACT-OWNER) (err ERR-NOT-AUTHORIZED))
    (var-set pool-locked true)
    (ok true)
  )
)

(define-public (unlock-pool)
  (begin
    (asserts! (is-eq tx-sender CONTRACT-OWNER) (err ERR-NOT-AUTHORIZED))
    (var-set pool-locked false)
    (ok true)
  )
)

(define-public (set-default-reward-amount (amount uint))
  (begin
    (asserts! (is-eq tx-sender CONTRACT-OWNER) (err ERR-NOT-AUTHORIZED))
    (asserts! (> amount u0) (err ERR-INVALID-AMOUNT))
    (var-set default-reward-amount amount)
    (ok true)
  )
)

(define-public (batch-create-rewards
    (items (list 50 {
        referral-id: uint,
        referrer: principal,
        referee: principal,
        amount: uint,
        expires-in: uint,
        proof-hash: (buff 32)
      }))
  )
  (fold create-reward-batch items (ok u0))
)

(define-private (create-reward-batch
    (item { referral-id: uint, referrer: principal, referee: principal, amount: uint, expires-in: uint, proof-hash: (buff 32) })
    (prev (response uint uint))
  )
  (match prev
    success (create-reward
      (get referral-id item)
      (get referrer item)
      (get referee item)
      (get amount item)
      (get expires-in item)
      (get proof-hash item)
    )
    error prev
  )
)

(define-private (update-referrer-pending (referrer principal) (amount uint))
  (let ((stats (get-referrer-stats referrer)))
    (map-set referrer-stats referrer
      (merge stats
        {
          total-rewards: (+ (get total-rewards stats) amount),
          pending-rewards: (+ (get pending-rewards stats) amount)
        }
      )
    )
    (ok true)
  )
)

(define-private (update-referrer-claimed (referrer principal) (amount uint))
  (let ((stats (get-referrer-stats referrer)))
    (map-set referrer-stats referrer
      (merge stats
        {
          successful-referrals: (+ (get successful-referrals stats) u1),
          pending-rewards: (- (get pending-rewards stats) amount),
          claimed-rewards: (+ (get claimed-rewards stats) amount)
        }
      )
    )
    (ok true)
  )
)

(define-private (update-referrer-cancelled (referrer principal) (amount uint))
  (let ((stats (get-referrer-stats referrer)))
    (map-set referrer-stats referrer
      (merge stats
        { pending-rewards: (- (get pending-rewards stats) amount) }
      )
    )
    (ok true)
  )
)

(define-read-only (get-reward-by-referral (referral-id uint))
  (map-get? rewards (unwrap! (map-get? referral-index referral-id) (err ERR-INVALID-REFERRAL))))

(define-public (emergency-withdraw (amount uint) (to principal))
  (begin
    (asserts! (is-eq tx-sender CONTRACT-OWNER) (err ERR-NOT-AUTHORIZED))
    (as-contract (stx-transfer? amount tx-sender to))
  )
)