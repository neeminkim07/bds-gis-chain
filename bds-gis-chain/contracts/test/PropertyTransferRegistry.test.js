const { expect } = require('chai');
const { ethers } = require('hardhat');

describe('PropertyTransferRegistry', function () {
  async function fixture() {
    const [owner, seller, buyer, other] = await ethers.getSigners();
    const deploymentId = ethers.id('deployment');
    const Factory = await ethers.getContractFactory('PropertyTransferRegistry');
    const registry = await Factory.deploy(deploymentId);
    await registry.waitForDeployment();
    const propertyKey = ethers.id('opaque-property-key');
    const transferKey = ethers.id('opaque-transfer-key');
    const operationId = ethers.id('operation-propose');
    await registry.initializeProperty(propertyKey, seller.address);
    return { registry, owner, seller, buyer, other, propertyKey, transferKey, operationId };
  }

  it('requires seller proposal, buyer acceptance, and updates manager only after acceptance', async function () {
    const { registry, seller, buyer, other, propertyKey, transferKey, operationId } = await fixture();
    await expect(registry.connect(other).propose(operationId, transferKey, propertyKey, buyer.address)).to.be.revertedWith('seller only');
    await registry.connect(seller).propose(operationId, transferKey, propertyKey, buyer.address);
    expect(await registry.managerOf(propertyKey)).to.equal(seller.address);
    await expect(registry.connect(other).accept(ethers.id('accept'), transferKey)).to.be.revertedWith('buyer only');
    await expect(registry.connect(buyer).accept(ethers.id('accept'), transferKey)).to.emit(registry, 'TransferResolved');
    expect(await registry.managerOf(propertyKey)).to.equal(buyer.address);
  });

  it('allows only the named buyer to reject and seller to cancel; ended offers can be re-proposed', async function () {
    const { registry, seller, buyer, other, propertyKey, transferKey } = await fixture();
    const propose = async (key) => registry.connect(seller).propose(ethers.id(`op-${key}`), key, propertyKey, buyer.address);
    await propose(transferKey);
    await expect(registry.connect(other).reject(ethers.id('reject'), transferKey)).to.be.revertedWith('buyer only');
    await registry.connect(buyer).reject(ethers.id('reject'), transferKey);
    const secondKey = ethers.id('second-transfer');
    await propose(secondKey);
    await expect(registry.connect(buyer).cancel(ethers.id('cancel'), secondKey)).to.be.revertedWith('seller only');
    await registry.connect(seller).cancel(ethers.id('cancel'), secondKey);
  });

  it('prevents acceptance after expiry and records expiry once', async function () {
    const { registry, seller, buyer, other, propertyKey, transferKey } = await fixture();
    await registry.connect(seller).propose(ethers.id('proposal'), transferKey, propertyKey, buyer.address);
    const item = await registry.transfers(transferKey);
    await ethers.provider.send('evm_setNextBlockTimestamp', [Number(item.expiresAt) + 1]);
    await expect(registry.connect(buyer).accept(ethers.id('late'), transferKey)).to.be.revertedWith('offer expired');
    await expect(registry.connect(other).expire(ethers.id('expire'), transferKey)).to.emit(registry, 'TransferResolved');
    await expect(registry.connect(other).accept(ethers.id('too-late'), transferKey)).to.be.revertedWith('not pending');
  });

  it('does not emit property codes or contact data in transfer events', async function () {
    const { registry, seller, buyer, propertyKey, transferKey } = await fixture();
    const receipt = await (await registry.connect(seller).propose(ethers.id('safe-event'), transferKey, propertyKey, buyer.address)).wait();
    const event = receipt.logs.map((log) => { try { return registry.interface.parseLog(log); } catch { return null; } }).find((entry) => entry?.name === 'TransferProposed');
    expect(event.args.propertyKey).to.equal(propertyKey);
    expect(event.args.buyer).to.equal(buyer.address);
    expect(event.args).not.to.have.property('code');
    expect(event.args).not.to.have.property('address');
  });
});
