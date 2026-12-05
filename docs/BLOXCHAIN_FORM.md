# Bloxchain Builder Feedback form — answers to paste

Form: https://forms.gle/DKkTisEkeEeh7nay7

1. **Project name and public GitHub repository URL**
   VouchPay — https://github.com/CryptoFortuneCat/vouchpay (feedback file: https://github.com/CryptoFortuneCat/vouchpay/blob/main/FEEDBACK.md)

2. **X (Twitter) handle** — *(fill in your own)*

3. **Networks** — Testnet, Ethereum (Sepolia)

4. **Package versions** — @bloxchain/sdk 2.0.2; official Sepolia catalog deployments (BasicFactory → BasicAccount) from official-deployed-addresses.json

5. **Setup closest to what you built** — Multiple actors sharing one governed Account
   (owner, AI agent signer, broadcaster/relayer, human approver roles on one BasicAccount)

6. **How did you use Bloxchain** — check:
   - Allowlisted contracts and actions (agent role may only call CreditGuard.pay / payApproved)
   - Review window / time-locked approval (40–69 credit payments are requested, then approved)
   - On-chain cancellation or rejection (owner rejects held payments; CreditGuard refuses <40 on-chain)
   - Meta-transactions (signed off-chain) (agent signs, broadcaster relays; owner approves with an EIP-712 signature in MetaMask)

7. **Overall developer experience (1–5)** — 3

8. **Most friction / took longest**
   ```
   1) cloneBlox with a 1-day timelock reverts with a bare OperationFailed() although the docs say 1 day is allowed; 2 days works. The factory swallows the initializer's revert reason.
   2) Minting needs ~76.7M gas but the SDK BasicFactory default is 16.7M; only found the answer in official-deployed-addresses.json (sendWithGasLimit). The SDK could read that per-network overlay automatically.
   3) BasicAccount disables attached payments (NotSupported), while the guard docs present ATTACHED_PAYMENT_RECIPIENT_SELECTOR as the way to whitelist payees; the guard checks only (target, selector), not amounts/recipients. We routed payments through our own CreditGuard policy contract instead — worth documenting as the recommended pattern.
   4) With estimated gas, the inner batch runs out of gas and is recorded FAILED while the outer tx succeeds; needed gasLimit=0 in the meta-tx and a high tx gas. A warning or inner-call simulation in the SDK would help.
   5) One flow needs many role grants (execution + handler selectors for both signer and executor roles); a "grant meta request-and-approve" recipe would save time.
   Details with suggestions: FEEDBACK.md in the repo.
   ```

9. **Continue after the hackathon** — Yes *(or Maybe — your call)*

10. **Follow up after the hackathon** — Yes *(your call)*

11. **Anything else**
   ```
   RBAC + target allowlisting + meta-tx approval that skips the timelock is exactly the right primitive for agent wallets: the agent can only request, the human signs once, no 2-day wait. readInnerOutcomes was essential for debugging. A first-class "policy contract" example for payments (amount/recipient checks) would make Bloxchain the obvious choice for agentic payments.
   ```
