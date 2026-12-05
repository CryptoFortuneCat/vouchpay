# Bloxchain integration feedback (VouchGate, ETHGlobal)

We built a governed agent wallet on the official Sepolia catalog (`BasicFactory → BasicAccount`, SDK 2.0.2):
an AI agent may only pay through our `CreditGuard` contract; payments are instant, held for owner approval, or
refused on-chain depending on the payee's credit score. Everything below happened while building that.

## What worked well
- **RBAC + target whitelist is the right primitive for agents.** "This role may call only `pay` on this one
  contract" was easy to express once understood, and it is a much stronger guarantee than an off-chain policy.
- **Meta-tx approval skipping the timelock** is exactly the human-in-the-loop UX agents need: the agent
  requests, the owner signs, the broadcaster relays — no 2-day wait, while the direct path stays time-locked.
- **`readInnerOutcomes`** made it possible to see inner `COMPLETED` / `FAILED` status and decoded reverts.
- Verified ABIs, `official-deployed-addresses.json` and the encoders (`encodeRegisterFunction`, `encodeAddFunctionToRole`, …) saved a lot of time.

## Friction we hit (in order), with suggestions

1. **`cloneBlox` with `timeLockPeriodSec = 86400` reverts with a bare `OperationFailed()`.**
   The NatSpec says "1 day to 90 days inclusive", but 1 day is rejected; 2 days works. The factory swallows the
   initializer's revert reason, so the only signal is `OperationFailed`.
   *Suggestion:* fix the doc or the bound, and bubble up the initializer's revert data from `_register`.

2. **Mint needs ~76.7M gas; the SDK's `BasicFactory` default is 16,777,216.**
   On Sepolia simulation reverts at 16.7M (and up to ~60M), again only as `OperationFailed`. We found the
   answer in `official-deployed-addresses.json → networks.sepolia.gas` (`sendWithGasLimit: 100000000`).
   *Suggestion:* have `BasicFactory` read the per-network gas overlay automatically, and mention it in the
   getting-started guide; a short note in the revert explanation (`explainError`) would also help.

3. **`BasicAccount` disables attached payments** (`executeWithPayment` and payments in meta request-and-approve
   revert `NotSupported`). The guard docs present `ATTACHED_PAYMENT_RECIPIENT_SELECTOR` as *the* way to whitelist
   payout recipients, so we designed around it before discovering this in the source.
   *Suggestion:* state it prominently in the guard-controller docs and the integrator checklist; also say
   plainly that the guard checks `(target, selector)` only — not amounts or recipients inside calldata — and
   show the "route payments through a policy contract" pattern as the recommended alternative.

4. **Inner execution silently fails when gas is estimated.** `eth_estimateGas` on
   `guardConfigBatchRequestAndApprove` returns the gas for the *outer* success path; the inner batch then runs
   out of gas and is recorded as `FAILED` with empty result while the outer tx shows success on Etherscan.
   We had to pass `gasLimit = 0` in the meta-tx and a high tx gas (40M) to get `COMPLETED`.
   *Suggestion:* SDK helpers could simulate the inner call (`eth_call` from the account) and size gas from that,
   or warn when a receipt contains an inner `FAILED`.

5. **Public RPC flakiness looks like protocol errors.** `publicnode` load-balances across nodes; the same
   `eth_call` alternated between success and `execution reverted`. Not Bloxchain's fault, but combined with
   bare `OperationFailed` it cost time. A troubleshooting note ("try a fixed gas / a different RPC") would help.

6. **Role wiring needs many grants for one flow.** For "agent signs instant pay, broadcaster relays" we needed
   grants on the execution selector *and* the handler selector for both roles, plus separate grants for the
   held path. `flowReadiness` helps after the fact; a recipe/macro ("grant meta request-and-approve for selector
   X to signer role A and executor role B") would make this much faster.

## Numbers
- Account mint: 76,738,267 gas. Guard config batch (3 schemas + 3 whitelist entries): see README links.
- Total Sepolia ETH used for the whole Bloxchain part: < 0.01 ETH.
