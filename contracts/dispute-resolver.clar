(define-constant ERR-NOT-AUTHORIZED u1000)
(define-constant ERR-INVALID-REF-ID u1001)
(define-constant ERR-INVALID-DESCRIPTION u1002)
(define-constant ERR-DISPUTE-ALREADY-EXISTS u1003)
(define-constant ERR-DISPUTE-NOT-FOUND u1004)
(define-constant ERR-INVALID-STATUS u1005)
(define-constant ERR-VOTING-CLOSED u1006)
(define-constant ERR-INSUFFICIENT-REPUTATION u1007)
(define-constant ERR-INVALID-VOTE u1008)
(define-constant ERR-INVALID-RESOLUTION-TYPE u1009)
(define-constant ERR-INVALID-ARBITRATION-FEE u1010)
(define-constant ERR-INVALID-VOTING-PERIOD u1011)
(define-constant ERR-INVALID-THRESHOLD u1012)
(define-constant ERR-MAX-DISPUTES-EXCEEDED u1013)
(define-constant ERR-INVALID-EVIDENCE-URI u1014)
(define-constant ERR-INVALID-PARTY u1015)
(define-constant ERR-ALREADY-VOTED u1016)
(define-constant ERR-INVALID-TIMESTAMP u1017)
(define-constant ERR-AUTHORITY-NOT-VERIFIED u1018)
(define-constant ERR-INVALID-MIN-REPUTATION u1019)
(define-constant ERR-INVALID-MAX-VOTES u1020)
(define-constant ERR-DISPUTE-UPDATE-NOT-ALLOWED u1021)
(define-constant ERR-INVALID-UPDATE-PARAM u1022)

(define-data-var next-dispute-id uint u0)
(define-data-var max-disputes uint u10000)
(define-data-var arbitration-fee uint u500)
(define-data-var authority-contract (optional principal) none)
(define-data-var voting-period uint u144)
(define-data-var resolution-threshold uint u51)
(define-data-var min-reputation-to-vote uint u500)

(define-map disputes
  uint
  {
    ref-id: uint,
    description: (string-ascii 200),
    status: (string-ascii 20),
    timestamp: uint,
    initiator: principal,
    respondent: principal,
    votes-yes: uint,
    votes-no: uint,
    total-votes: uint,
    evidence-uri: (string-ascii 100),
    resolution-type: (string-ascii 20),
    end-time: uint,
    resolved: bool,
    winner: (optional principal)
  }
)

(define-map dispute-votes
  { dispute-id: uint, voter: principal }
  bool
)

(define-map dispute-updates
  uint
  {
    update-description: (string-ascii 200),
    update-timestamp: uint,
    updater: principal
  }
)

(define-trait referral-tracker-trait
  (
    (get-status (uint) (response (string-ascii 20) uint))
    (mark-satisfied (uint) (response bool uint))
  )
)

(define-trait user-registry-trait
  (
    (get-reputation (principal) (response uint uint))
  )
)

(define-read-only (get-dispute (id uint))
  (map-get? disputes id)
)

(define-read-only (get-dispute-update (id uint))
  (map-get? dispute-updates id)
)

(define-read-only (has-voted (id uint) (voter principal))
  (is-some (map-get? dispute-votes { dispute-id: id, voter: voter }))
)

(define-private (validate-ref-id (ref-id uint))
  (if (> ref-id u0)
    (ok true)
    (err ERR-INVALID-REF-ID)
  )
)

(define-private (validate-description (desc (string-ascii 200)))
  (if (and (> (len desc) u0) (<= (len desc) u200))
    (ok true)
    (err ERR-INVALID-DESCRIPTION)
  )
)

(define-private (validate-status (status (string-ascii 20)))
  (if (or (is-eq status "open") (is-eq status "voting") (is-eq status "resolved"))
    (ok true)
    (err ERR-INVALID-STATUS)
  )
)

(define-private (validate-vote (vote bool))
  (ok true)
)

(define-private (validate-resolution-type (res-type (string-ascii 20)))
  (if (or (is-eq res-type "mutual") (is-eq res-type "voted") (is-eq res-type "arbitrated"))
    (ok true)
    (err ERR-INVALID-RESOLUTION-TYPE)
  )
)

(define-private (validate-evidence-uri (uri (string-ascii 100)))
  (if (<= (len uri) u100)
    (ok true)
    (err ERR-INVALID-EVIDENCE-URI)
  )
)

(define-private (validate-party (party principal))
  (if (not (is-eq party tx-sender))
    (ok true)
    (err ERR-INVALID-PARTY)
  )
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
    (ok true)
    (err ERR-INVALID-TIMESTAMP)
  )
)

(define-private (validate-min-reputation (rep uint))
  (if (>= rep u100)
    (ok true)
    (err ERR-INVALID-MIN-REPUTATION)
  )
)

(define-private (validate-voting-period (period uint))
  (if (and (> period u0) (<= period u1008))
    (ok true)
    (err ERR-INVALID-VOTING-PERIOD)
  )
)

(define-private (validate-threshold (thresh uint))
  (if (and (> thresh u0) (<= thresh u100))
    (ok true)
    (err ERR-INVALID-THRESHOLD)
  )
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (asserts! (is-none (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-arbitration-fee (new-fee uint))
  (begin
    (asserts! (>= new-fee u0) (err ERR-INVALID-ARBITRATION-FEE))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set arbitration-fee new-fee)
    (ok true)
  )
)

(define-public (set-voting-period (new-period uint))
  (begin
    (try! (validate-voting-period new-period))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set voting-period new-period)
    (ok true)
  )
)

(define-public (set-resolution-threshold (new-thresh uint))
  (begin
    (try! (validate-threshold new-thresh))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set resolution-threshold new-thresh)
    (ok true)
  )
)

(define-public (set-min-reputation-to-vote (new-min uint))
  (begin
    (try! (validate-min-reputation new-min))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set min-reputation-to-vote new-min)
    (ok true)
  )
)

(define-public (file-dispute
  (ref-id uint)
  (description (string-ascii 200))
  (respondent principal)
  (evidence-uri (string-ascii 100))
  (referral-tracker <referral-tracker-trait>)
)
  (let
    (
      (next-id (var-get next-dispute-id))
      (current-max (var-get max-disputes))
      (ref-status (unwrap! (contract-call? referral-tracker get-status ref-id) (err ERR-INVALID-REF-ID)))
    )
    (asserts! (< next-id current-max) (err ERR-MAX-DISPUTES-EXCEEDED))
    (try! (validate-ref-id ref-id))
    (try! (validate-description description))
    (try! (validate-party respondent))
    (try! (validate-evidence-uri evidence-uri))
    (asserts! (is-eq ref-status "referred") (err ERR-INVALID-STATUS))
    (try! (stx-transfer? (var-get arbitration-fee) tx-sender (unwrap! (var-get authority-contract) (err ERR-AUTHORITY-NOT-VERIFIED))))
    (map-set disputes next-id
      {
        ref-id: ref-id,
        description: description,
        status: "open",
        timestamp: block-height,
        initiator: tx-sender,
        respondent: respondent,
        votes-yes: u0,
        votes-no: u0,
        total-votes: u0,
        evidence-uri: evidence-uri,
        resolution-type: "none",
        end-time: (+ block-height (var-get voting-period)),
        resolved: false,
        winner: none
      }
    )
    (var-set next-dispute-id (+ next-id u1))
    (print { event: "dispute-filed", id: next-id })
    (ok next-id)
  )
)

(define-public (vote-on-resolution
  (dispute-id uint)
  (vote bool)
  (user-registry <user-registry-trait>)
)
  (let
    (
      (dispute (unwrap! (map-get? disputes dispute-id) (err ERR-DISPUTE-NOT-FOUND)))
      (user-rep (unwrap! (contract-call? user-registry get-reputation tx-sender) (err ERR-NOT-AUTHORIZED)))
    )
    (asserts! (is-eq (get status dispute) "voting") (err ERR-VOTING-CLOSED))
    (asserts! (>= user-rep (var-get min-reputation-to-vote)) (err ERR-INSUFFICIENT-REPUTATION))
    (asserts! (not (has-voted dispute-id tx-sender)) (err ERR-ALREADY-VOTED))
    (asserts! (< block-height (get end-time dispute)) (err ERR-VOTING-CLOSED))
    (try! (validate-vote vote))
    (map-set dispute-votes { dispute-id: dispute-id, voter: tx-sender } vote)
    (let
      (
        (new-yes (if vote (+ (get votes-yes dispute) user-rep) (get votes-yes dispute)))
        (new-no (if vote (get votes-no dispute) (+ (get votes-no dispute) user-rep)))
        (new-total (+ (get total-votes dispute) user-rep))
      )
      (map-set disputes dispute-id
        (merge dispute
          {
            votes-yes: new-yes,
            votes-no: new-no,
            total-votes: new-total
          }
        )
      )
    )
    (print { event: "vote-cast", id: dispute-id, voter: tx-sender })
    (ok true)
  )
)

(define-public (resolve-dispute
  (dispute-id uint)
  (is-mutual bool)
  (resolution-type (string-ascii 20))
  (referral-tracker <referral-tracker-trait>)
)
  (let
    (
      (dispute (unwrap! (map-get? disputes dispute-id) (err ERR-DISPUTE-NOT-FOUND)))
    )
    (asserts! (or (is-eq tx-sender (get initiator dispute)) (is-eq tx-sender (get respondent dispute))) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (get resolved dispute)) (err ERR-INVALID-STATUS))
    (try! (validate-resolution-type resolution-type))
    (if is-mutual
      (begin
        (asserts! (is-eq (get status dispute) "open") (err ERR-INVALID-STATUS))
        (map-set disputes dispute-id
          (merge dispute
            {
              status: "resolved",
              resolution-type: resolution-type,
              resolved: true,
              winner: none
            }
          )
        )
      )
      (begin
        (asserts! (is-eq (get status dispute) "voting") (err ERR-INVALID-STATUS))
        (asserts! (>= block-height (get end-time dispute)) (err ERR-VOTING-CLOSED))
        (let
          (
            (yes-pct (/ (* (get votes-yes dispute) u100) (get total-votes dispute)))
            (winner (if (>= yes-pct (var-get resolution-threshold)) (get initiator dispute) (get respondent dispute)))
          )
          (map-set disputes dispute-id
            (merge dispute
              {
                status: "resolved",
                resolution-type: resolution-type,
                resolved: true,
                winner: (some winner)
              }
            )
          )
        )
      )
    )
    (try! (contract-call? referral-tracker mark-satisfied (get ref-id dispute)))
    (print { event: "dispute-resolved", id: dispute-id })
    (ok true)
  )
)

(define-public (start-voting (dispute-id uint))
  (let
    (
      (dispute (unwrap! (map-get? disputes dispute-id) (err ERR-DISPUTE-NOT-FOUND)))
    )
    (asserts! (or (is-eq tx-sender (get initiator dispute)) (is-eq tx-sender (get respondent dispute))) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-eq (get status dispute) "open") (err ERR-INVALID-STATUS))
    (map-set disputes dispute-id
      (merge dispute
        {
          status: "voting",
          end-time: (+ block-height (var-get voting-period))
        }
      )
    )
    (print { event: "voting-started", id: dispute-id })
    (ok true)
  )
)

(define-public (update-dispute-description
  (dispute-id uint)
  (new-description (string-ascii 200))
)
  (let
    (
      (dispute (unwrap! (map-get? disputes dispute-id) (err ERR-DISPUTE-NOT-FOUND)))
    )
    (asserts! (is-eq tx-sender (get initiator dispute)) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (get resolved dispute)) (err ERR-DISPUTE-UPDATE-NOT-ALLOWED))
    (try! (validate-description new-description))
    (map-set disputes dispute-id
      (merge dispute { description: new-description })
    )
    (map-set dispute-updates dispute-id
      {
        update-description: new-description,
        update-timestamp: block-height,
        updater: tx-sender
      }
    )
    (print { event: "dispute-updated", id: dispute-id })
    (ok true)
  )
)

(define-public (get-dispute-count)
  (ok (var-get next-dispute-id))
)