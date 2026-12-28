# Services (frontend only, mock data)

Four technology services plus a shared kit. Every screen talks to these files only, never to the local store
directly for security, AI, ML, LLM or ledger data. Today every function runs in the browser against the local
store (`src/lib/local/store`) and returns demo data. Real services replace the **bodies** later and keep the
**names, inputs and return shapes** listed here.

- **Group A (display)** — returns data to show. Signature: `Promise<T>`. Screens read it with `useSvc` (TanStack Query)
  and show skeleton → data → empty → `LoadError` with retry.
- **Group B (flow)** — a step the user takes. Signature: `Promise<ServiceResult<T>>` (`success`, `needs_approval`,
  `error` with `reason`, `blocked` with `until`). Screens run it with `useFlow` (`src/lib/flow.ts`) and show
  `FlowMessage`. Every Group B function accepts `opts?: CallOptions` whose `simulate` value (picked from the
  **Demo outcome** menu) forces an error or edge state so every screen state can be reached.
- Pure helpers (no I/O) are marked **helper**; they stay in the frontend when the backend is added.

## How to switch from mock to real

1. Each service file has `export const USE_MOCK = true` and a `real()` stub that throws "not connected yet".
2. Implement the real call inside each `if (!USE_MOCK) return real();` branch — for example a `createServerFn`
   that calls your API — returning the same shape as the mock body below it.
3. Flip `USE_MOCK` to `false` in that one file. Screens do not change.
4. Keep `ServiceResult` reasons the same (`expired`, `wrong_code`, `too_far`, `not_understood`, …) because screens
   switch on them.
5. Remove the **Demo outcome** menus (`DemoOutcome`) and **Demo data** badges (`DemoBadge`) once a service is real.

## kit.ts (shared)

| Function | Inputs → Output | Used by | Group |
|---|---|---|---|
| `ok`, `fail`, `blocked` | data / message, reason, until → `ServiceResult<T>` | all service files | helper |
| `mockDelay` | ms → `Promise<void>` (0 ms in tests) | all service files | helper (mock only) |
| `sha256Hex` | string → `Promise<string>` real SHA-256 (Web Crypto, from `@/lib/crypto`) | audit log, ledger, commitments, AI records | helper |
| `demoSeedHashUnsafe`, `shortHash` | string → fast non-cryptographic hex (demo seeding only, never security) / `0x123456…abcd` | `seeded`, `CopyHash` | helper (mock only) |
| `pseudonym` | id → `Promise<'acct-xxxxxxxxxx'>` | Ledger auditor views | helper |
| `seeded` | seed → repeatable random generator | demo data in all services | helper (mock only) |
| `kvGet`, `kvSet` | key, fallback / key, value → stored value | all service files | helper (mock only) |
| `placeFor` | seed → `{ place, device, ip }` | audit log, security overview | helper (mock only) |
| `checkCode` | code record → `'ok' \| 'expired' \| 'wrong_code' \| 'too_many'` | MFA, step-up, sign-in code | helper |
| `sixDigits` | → 6-digit code string | MFA, step-up, sign-in code | helper (mock only) |
| Types `ServiceResult`, `Simulate`, `CallOptions` | — | every Group B screen | — |

## security-service.ts

| Function | Inputs → Output | Screens | Group |
|---|---|---|---|
| `getTrustScore` | subjectId, `'vendor' \| 'partner'` → `TrustScore` (score, band, factors) | Trust badge on Manager request compare cards, Vendor Insights, Delivery Partner Trust and ratings | A |
| `computeTrust`, `trustBand` | same → `TrustScore` / band | used inside the service | helper |
| `listTrustScores` | → `TrustScore[]` for every vendor and partner | Automated admin → Trust score changes | A |
| `getDataScope` | role, businessType → `DataScope` (can see / cannot see) | Header **Scope** badge (all roles), Security centre data access card | A |
| `getMfaStatus` | → `MfaStatus` | Security centre (all roles) | A |
| `startMfaSetup` | method, opts → `ServiceResult<MfaChallenge>` | Security centre → two-step sign-in | B |
| `verifyMfaSetup` | code, opts → `ServiceResult<{ backup_codes }>` | Security centre | B |
| `markBackupSaved`, `disableMfa` | → `{ success }` | Security centre | B |
| `requestStepUp` | action, opts → `ServiceResult<StepUpChallenge>` | Step-up dialog before: invoice approval and payment release (Manager), invoice submit and partner assignment (Vendor), payout change and final delivery (Delivery Partner) | B |
| `verifyStepUp` | challengeId, code, opts → `ServiceResult<{ verified_at }>` | Step-up dialog | B |
| `metresBetween`, `isNearPoint`, `NEAR_METERS` (200 m) | two points → metres / boolean | Delivery job card | helper |
| `checkProximity` | point, position, opts → `ServiceResult<Proximity>` | Delivery Partner active job: location-bound pickup and delivery codes (locked / near / unlocked / no location) | B |
| `confirmHandoverCode` | jobId, kind, code, opts → `ServiceResult<{ confirmed }>` | Delivery Partner active job | B |
| `nextLoginState`, `MAX_LOGIN_FAILS`, `LOGIN_LOCK_MS` | state, success, now → new lock state | tests | helper |
| `checkSignIn`, `recordSignIn`, `startSignInCode`, `verifySignInCode`, `mfaRequiredFor` | email (+ code) → `ServiceResult` | **not on a screen yet** (sign-in lockout is pending, see roadmap) | B |
| `getSecurityOverview` | → `SecurityOverview` (sessions, devices, recent sign-ins) | Security centre (all roles) | A |
| `entryHash`, `verifyChain`, `GENESIS_HASH` | prev, entry → `Promise<string>` = SHA-256(seq \| actor \| action \| detail \| time \| prev_hash); entries → `Promise<chain check>` | tests, `verifyAuditChain` | helper |
| `sealAudit` | → `Promise<Sealed[]>` (appends new events to the stored chain) | audit views | helper (mock only) |
| `listAuditorAudit`, `auditorCsv` | → `Promise<AuditorEntry[]>` (pseudonymous, no details) / CSV | Ledger auditor → Audit log | A |
| `checkTotp` | secret, code, now, last_step → `{ verdict: 'ok' \| 'expired' \| 'wrong_code' \| 'reused' }` | MFA setup, sign-in | helper |
| `usesAuthenticatorApp` | email → boolean | sign-in code screen | helper |
| `listAuditLog` | `{ scope, q?, action? }` → `{ entries, actions }` | Security centre (own entries), Automated admin → Audit log (all entries) | A |
| `verifyAuditChain` | onProgress, opts → `ServiceResult<ChainCheck>` | Security centre, Automated admin → Audit log | B |
| `auditCsv` | entries → CSV text | Export CSV buttons | helper |
| `detectAnomalies`, `detectVendorAnomalies` | managerId / vendorId → `Anomaly[]` | used by `listAnomalies` | helper |
| `listAnomalies` | subjectId → `Anomaly[]` (role-aware) | Manager Insights & alerts, Vendor Insights | A |
| `runDemoScan` | opts → `ServiceResult<{ added }>` | Anomaly alerts → Run demo scan | B (mock only) |
| `decideAnomaly` | id, decision, note, opts → `ServiceResult<{ status }>` | Anomaly alerts (owner dismisses or investigates their own alert) | B |
| `listVerificationFeed` | → `VerificationEvent[]` | Automated admin → Verification feed, Overview | A |
| `listTrustChanges` | → `TrustChange[]` | Automated admin → Trust score changes, Overview | A |
| `listAutoAlerts` | → `AutoAlert[]` with `action_taken` | Automated admin → Automatic alerts, Overview | A |
| `getSystemHealth` | → `SystemHealth` | Automated admin → Overview | A |
| `AUTO_RULES` | constant list of rules | Automated admin → Rules | A |

## ai-ml-service.ts

| Function | Inputs → Output | Screens | Group |
|---|---|---|---|
| `classifyPrice`, `expectedUnitPrice`, `fairPriceFor` | prices / item / invoice → position and range | used by `getFairPrice` | helper |
| `getFairPrice` | invoiceId → `FairPrice \| null` | Manager request → invoice panel (fair-price indicator) | A |
| `estimateFor`, `etaHours` | job, vehicle → `DeliveryEstimate` | used by `getDeliveryEstimate` | helper |
| `getDeliveryEstimate` | jobId → `DeliveryEstimate \| null` | Delivery Partner job cards and active job (ETA chip) | A |
| `getDemandForecast` | vendorId → `ForecastRow[]` | Vendor Insights → Demand forecast | A |
| `getManagerInsights` | managerId → `ManagerInsights` | Manager Insights & alerts | A |
| `rankQuotesFor` | requestId → `QuoteRank[]` | used by `summarizeQuotes` | helper |
| `scoreDispatch` | jobId → `DispatchScore[]` | used by `suggestDispatch` | helper |

## llm-service.ts

| Function | Inputs → Output | Screens | Group |
|---|---|---|---|
| `AI_FEATURES` | constant list (feature, label, roles) | AI activity and settings | A |
| `getAiSettings` / `saveAiSettings` | → `AiSettings` (features on/off, language) / settings → `{ success }` | AI activity and settings (all roles); every AI feature checks it | A / B |
| `recordAiDecision` | `{ feature, summary, decision, detail? }` → entry | Human approval gate (`AiApprovalGate`) | B |
| `listAiActivity` | → `AiActivity[]` | AI activity (all roles) | A |
| `parseRequestText` | text, businessType → `RequestDraft \| null` (English and Tamil, catalog of the chosen business type) | tests, `draftRequest` | helper |
| `draftRequest` | text, businessType, opts → `ServiceResult<RequestDraft>` | Manager New request → **Ask AI to draft this request** (typed or voice) | B |
| `summarizeQuotes` | requestId, opts → `ServiceResult<QuoteSummary>` | **not on a screen yet** (AI quote summary is pending, see roadmap) | B |
| `suggestInvoice` | requestId, opts → `ServiceResult<InvoiceSuggestion>` | Vendor invoice form → AI invoice helper | B |
| `suggestDispatch` | jobId, opts → `ServiceResult<DispatchSuggestion>` | Vendor Orders and delivery → dispatch suggestion | B |
| `assistantReply`, `ASSISTANT_PROMPTS` | role, question, lang → reply / suggested prompts per role and language | AI assistant drawer | helper |
| `askAssistant` | role, history, `{ lang, simulate }` → `ServiceResult<{ reply }>` | AI assistant drawer (all roles) | B |
| `guessItemFromPhoto`, `confidenceLevel`, `isLowConfidence` | photos, catalog → `ItemImageAnalysis` | custom item review | helper |
| `analyseItemImage` | image(s), `{ businessType, categories }`, opts → `ServiceResult<ItemImageAnalysis>` | Add a custom item → photo (Upload or Camera) | B |

## blockchain-service.ts

| Function | Inputs → Output | Screens | Group |
|---|---|---|---|
| `KIND_LABEL`, `DISPUTE_REVIEW_MS` | constants | Ledger explorer, disputes | A |
| `escrowStateOf`, `canRelease`, `canDispute` | invoice/job/record state → `EscrowState` / boolean | escrow panel, tests | helper |
| `getEscrow` | invoiceId → `Escrow \| null` | Escrow timeline on Manager request invoice, Vendor quotes and orders; escrow chip on Vendor quotes | A |
| `releaseEscrow` | invoiceId, opts → `ServiceResult<Escrow>` | Manager invoice → Release payment (after step-up) | B |
| `disputeEscrow` | invoiceId, reason, opts → `ServiceResult<Escrow>` | Manager invoice → Raise dispute | B |
| `getLedgerRecord` | kind, refId → `LedgerRecord \| null` | Ledger record card on invoices (Manager, Vendor) and on each completed trip (Delivery Partner) | A |
| `listBlocks` | q? → `LedgerBlock[]` | Ledger explorer (Manager, Vendor), Automated admin → Audit log and ledger | A |
| `listDisputes` | → `DisputeCase[]` | Automated admin → Dispute handling, Overview | A |

## Related frontend helpers (not services)

- `src/lib/speech.ts` — `useSpeech`, `recognitionCtor`, `speechErrorState`: browser speech recognition in English
  (`en-IN`) and Tamil (`ta-IN`) with listening / thinking / not understood / permission denied / unsupported states.
  Unsupported browsers fall back to typing. Used by `VoiceTextInput` in the assistant drawer and the New request drafter.
- `src/components/trust/kit.tsx` — `useSvc`, `DemoBadge`, `DemoOutcome`, `FlowMessage`, `LoadError`, `ToneChip`,
  `PricePrivacyBanner`, `CopyHash`, `ScoreBar`.


## Security additions (all: Demo — stored in this browser. Real enforcement needs a server.)

| File / function | Inputs → Output | Notes |
|---|---|---|
| `src/lib/crypto.ts` `sha256Hex`, `hashPassword`, `verifyPassword`, `totpAt`, `totpCode`, `verifyTotp`, `newTotpSecret`, `otpauthUrl`, `constantTimeEqual` | Web Crypto only | PBKDF2-SHA256, 16-byte salt, 210,000 iterations; TOTP RFC 6238 HMAC-SHA1, 30 s, 6 digits, ±1 step. Server: bcrypt or Argon2id. |
| `src/lib/local/auth.ts` `checkPassword`, `signIn`, `signUp`, `changePassword` | now `async` | Plain-text accounts upgrade to `password_hash` on next sign-in. |
| `startMfaSetup('app')` | → `ServiceResult<MfaChallenge>` with real base32 `secret`, `otpauth_url`, empty `demo_code` | `verifyMfaSetup` checks a real TOTP code. |
| `startSignInCode` / `verifySignInCode` | → adds `method`; TOTP for authenticator accounts; `blocked` with `reason: 'rate_limited'` | Rate limit 5 / min. |
| `src/lib/rate-limit.ts` `rateLimit(key, max, windowMs)`, `limit(name, who)` | → `RateResult` | sign-in codes 5/min, step-up 5/min, handover 5/min, messages 20/min (`RateLimitError`), AI 10/min. |
| `src/lib/session-timeout.ts` `sessionTimeoutState`, `getIdleMinutes`, `setIdleMinutes` | pure / kv | Idle 5/15/30 min (default 15), max 8 h, warning 60 s; `SessionTimeout` component in `PortalShell` and auditor shell. |
| `src/lib/validation.ts` schemas, `sanitizeText`, `checkUpload`, `checkUploadBytes` | Zod | JPG/PNG/WebP/PDF ≤ 5 MB with magic-byte check; SVG/HTML refused. Applied in `ImageSourceButtons` and `ImagePicker`. |
| `src/lib/route-guard.ts` `guardRoute(path, user)` | → `ok \| login \| not_allowed` | Used by `_authenticated` and `/admin`; `/not-allowed` page. |
| blockchain `commitPrice`, `computePriceCommitment`, `verifyInvoicePrice` | → commitment = SHA-256(request_id \| vendor_id \| salt \| total_in_paise) | `issueInvoice` stores `price_commitment` + `price_salt`; ledger tx `price_commitment` carries only the hash; `amount` is always `null` on the ledger. |
| blockchain `getSealedQuotes`, `commitSealedQuote`, `revealSealedQuote`, `sealedPhase`, `sealedVendorState` | Group A / B / helper | States: committing, waiting, reveal_open, revealed, mismatch, missed. |
| blockchain `listAuditorBlocks`, `verifyCommitmentOnLedger`, `listAuditorSealed`, `verifyLedger`, `verifyBlocks` | hash-only views | Ledger auditor. |
| llm `recordAiDecision` | adds `input_hash`, `output_hash`, `prev_hash`, `hash` (chained) | `listAiDecisionRecords`, `listAuditorAiRecords`, `verifyAiRecord`. |
