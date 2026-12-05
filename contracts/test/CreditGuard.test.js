const { expect } = require("chai");
const hre = require("hardhat");
const { getAddress } = require("viem");

const U = (n) => BigInt(n) * 10n ** 6n;

async function deploy() {
  const [admin, scorer, wallet, good, fresh, sybil, stranger] = await hre.viem.getWalletClients();
  const token = await hre.viem.deployContract("MockERC20");
  const gate = await hre.viem.deployContract("CreditGuard", [wallet.account.address, token.address, scorer.account.address, U(10)]);
  await token.write.mint([wallet.account.address, U(1000)]);
  const asWallet = (c) => hre.viem.getContractAt(c === "token" ? "MockERC20" : "CreditGuard", c === "token" ? token.address : gate.address, { client: { wallet } });
  const tW = await asWallet("token");
  await tW.write.approve([gate.address, U(1000)]);
  const gS = await hre.viem.getContractAt("CreditGuard", gate.address, { client: { wallet: scorer } });
  await gS.write.setScores([[good.account.address, fresh.account.address, sybil.account.address], [92, 45, 8]]);
  const gW = await asWallet("gate");
  const gX = await hre.viem.getContractAt("CreditGuard", gate.address, { client: { wallet: stranger } });
  return { gate, gW, gS, gX, token, good, fresh, sybil, stranger, wallet };
}

describe("CreditGuard", () => {
  it("check() maps scores to allow / pending / reject", async () => {
    const { gate, good, fresh, sybil, stranger } = await deploy();
    expect((await gate.read.check([good.account.address, U(5)]))[0]).to.equal(0);
    expect((await gate.read.check([good.account.address, U(50)]))[0]).to.equal(1); // over limit -> pending
    expect((await gate.read.check([fresh.account.address, U(5)]))[0]).to.equal(1);
    expect((await gate.read.check([sybil.account.address, U(5)]))[0]).to.equal(2);
    expect((await gate.read.check([stranger.account.address, U(5)]))[0]).to.equal(2); // unregistered
  });

  it("pay(): high score within limit is paid instantly", async () => {
    const { gW, token, good } = await deploy();
    await gW.write.pay([good.account.address, U(5)]);
    expect(await token.read.balanceOf([good.account.address])).to.equal(U(5));
  });

  it("pay(): rejects the sybil, the new agent, unregistered payees and over-limit amounts", async () => {
    const { gW, good, fresh, sybil, stranger } = await deploy();
    await expect(gW.write.pay([sybil.account.address, U(1)])).to.be.rejectedWith("ScoreTooLow");
    await expect(gW.write.pay([fresh.account.address, U(1)])).to.be.rejectedWith("ScoreTooLow");
    await expect(gW.write.pay([stranger.account.address, U(1)])).to.be.rejectedWith("Unregistered");
    await expect(gW.write.pay([good.account.address, U(11)])).to.be.rejectedWith("OverLimit");
  });

  it("payApproved(): pays mid-score payees, still refuses the sybil", async () => {
    const { gW, token, fresh, sybil } = await deploy();
    await gW.write.payApproved([fresh.account.address, U(20)]);
    expect(await token.read.balanceOf([fresh.account.address])).to.equal(U(20));
    await expect(gW.write.payApproved([sybil.account.address, U(1)])).to.be.rejectedWith("ScoreTooLow");
  });

  it("only the governed wallet can pay; only the scorer can score; only admin sets limit", async () => {
    const { gX, good } = await deploy();
    await expect(gX.write.pay([good.account.address, U(1)])).to.be.rejectedWith("NotWallet");
    await expect(gX.write.payApproved([good.account.address, U(1)])).to.be.rejectedWith("NotWallet");
    await expect(gX.write.setScore([good.account.address, 100])).to.be.rejectedWith("NotScorer");
    await expect(gX.write.setLimit([U(1000)])).to.be.rejectedWith("NotAdmin");
  });

  it("score updates take effect immediately (sybil downgraded after payment history changes)", async () => {
    const { gW, gS, good } = await deploy();
    await gS.write.setScore([good.account.address, 30]);
    await expect(gW.write.pay([good.account.address, U(1)])).to.be.rejectedWith("ScoreTooLow");
    await expect(gS.write.setScore([good.account.address, 101])).to.be.rejectedWith("BadScore");
  });
});
