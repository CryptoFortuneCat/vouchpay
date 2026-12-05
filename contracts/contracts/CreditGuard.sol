// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title CreditGuard
/// @notice On-chain payment gate for a governed agent wallet. The VouchGate scoring service writes each payee's
///         credit score (0-100) here; the wallet (a Bloxchain BasicAccount whose agent role may ONLY call this
///         contract) pays through it, and the gate enforces the policy:
///           score >= ALLOW_MIN and amount <= limit  -> pay()          succeeds (instant, agent-signed)
///           PENDING_MIN <= score                    -> payApproved()  succeeds (only reachable after owner approval)
///           score < PENDING_MIN or unregistered     -> both revert    (on-chain reject)
///         Funds never sit here: the wallet approves this contract and payments use transferFrom(wallet, payee).
contract CreditGuard {
    using SafeERC20 for IERC20;

    uint8 public constant ALLOW_MIN = 70;
    uint8 public constant PENDING_MIN = 40;

    struct Score {
        uint8 score;
        uint64 updatedAt;
        bool registered;
    }

    address public admin;
    address public scorer;
    address public immutable wallet;
    IERC20 public immutable token;
    uint256 public perPaymentLimit;
    mapping(address => Score) public scores;

    event ScoreSet(address indexed payee, uint8 score, bool registered);
    event Paid(address indexed payee, uint256 amount, uint8 score, bool humanApproved);
    event LimitSet(uint256 limit);
    event ScorerSet(address scorer);

    error NotAdmin();
    error NotScorer();
    error NotWallet();
    error Unregistered(address payee);
    error ScoreTooLow(address payee, uint8 score, uint8 required);
    error OverLimit(uint256 amount, uint256 limit);
    error BadScore(uint8 score);
    error LengthMismatch();

    constructor(address wallet_, IERC20 token_, address scorer_, uint256 perPaymentLimit_) {
        admin = msg.sender;
        wallet = wallet_;
        token = token_;
        scorer = scorer_;
        perPaymentLimit = perPaymentLimit_;
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    modifier onlyWallet() {
        if (msg.sender != wallet) revert NotWallet();
        _;
    }

    // ---------------- scorer ----------------

    function setScore(address payee, uint8 score_) public {
        if (msg.sender != scorer) revert NotScorer();
        if (score_ > 100) revert BadScore(score_);
        scores[payee] = Score(score_, uint64(block.timestamp), true);
        emit ScoreSet(payee, score_, true);
    }

    function setScores(address[] calldata payees, uint8[] calldata s) external {
        if (payees.length != s.length) revert LengthMismatch();
        for (uint256 i; i < payees.length; ++i) setScore(payees[i], s[i]);
    }

    function unregister(address payee) external {
        if (msg.sender != scorer) revert NotScorer();
        delete scores[payee];
        emit ScoreSet(payee, 0, false);
    }

    // ---------------- admin ----------------

    function setLimit(uint256 limit) external onlyAdmin {
        perPaymentLimit = limit;
        emit LimitSet(limit);
    }

    function setScorer(address s) external onlyAdmin {
        scorer = s;
        emit ScorerSet(s);
    }

    // ---------------- views ----------------

    /// @return decision 0 = allow, 1 = pending (needs human approval), 2 = reject
    function check(address payee, uint256 amount) public view returns (uint8 decision, uint8 score) {
        Score memory s = scores[payee];
        if (!s.registered || s.score < PENDING_MIN) return (2, s.score);
        if (s.score >= ALLOW_MIN && amount <= perPaymentLimit) return (0, s.score);
        return (1, s.score);
    }

    // ---------------- payments (wallet only) ----------------

    /// @notice Instant path. The agent signs; no human in the loop. Only for high scores within the limit.
    function pay(address payee, uint256 amount) external onlyWallet {
        Score memory s = scores[payee];
        if (!s.registered) revert Unregistered(payee);
        if (s.score < ALLOW_MIN) revert ScoreTooLow(payee, s.score, ALLOW_MIN);
        if (amount > perPaymentLimit) revert OverLimit(amount, perPaymentLimit);
        token.safeTransferFrom(wallet, payee, amount);
        emit Paid(payee, amount, s.score, false);
    }

    /// @notice Held path. The wallet's RBAC lets the agent only *request* this call; it executes after the owner
    ///         approves. Still refuses payees below PENDING_MIN even if a human approves.
    function payApproved(address payee, uint256 amount) external onlyWallet {
        Score memory s = scores[payee];
        if (!s.registered) revert Unregistered(payee);
        if (s.score < PENDING_MIN) revert ScoreTooLow(payee, s.score, PENDING_MIN);
        token.safeTransferFrom(wallet, payee, amount);
        emit Paid(payee, amount, s.score, true);
    }
}
