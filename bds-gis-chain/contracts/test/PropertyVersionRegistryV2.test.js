const { expect } = require('chai');
const { ethers } = require('hardhat');

describe('PropertyVersionRegistryV2', function () {
  it('stores append-only commitments under opaque keys and enforces writer access', async function () {
    const [owner, writer, outsider] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory('PropertyVersionRegistryV2');
    const registry = await Factory.deploy(ethers.id('deployment-v2'));
    const propertyKey = ethers.id('random-property-key');
    const operation1 = ethers.id('operation-1');
    const first = ethers.id('salted-commitment-1');
    await expect(registry.registerVersion(operation1, propertyKey, first)).to.emit(registry, 'VersionCommitted');
    await registry.setWriter(writer.address, true);
    const operation2 = ethers.id('operation-2');
    const second = ethers.id('salted-commitment-2');
    await registry.connect(writer).registerVersion(operation2, propertyKey, second);
    await expect(registry.connect(writer).registerVersion(operation2, propertyKey, second)).to.be.revertedWith('operation already used');
    expect(await registry.getHistoryCount(propertyKey)).to.equal(2);
    expect((await registry.getVersion(propertyKey, 2))[0]).to.equal(second);
    await expect(registry.connect(outsider).registerVersion(ethers.id('x'), propertyKey, first)).to.be.revertedWith('writer only');
  });
});
