const { expect } = require('chai');
const { ethers } = require('hardhat');

describe('PropertyRegistry', function () {
  async function deploy() {
    const [owner, writer, outsider] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory('PropertyRegistry');
    const registry = await Factory.deploy();
    return { registry, owner, writer, outsider };
  }

  it('stores append-only versions and emits the registering account', async function () {
    const { registry, owner } = await deploy();
    const hash = ethers.keccak256(ethers.toUtf8Bytes('property version one'));
    await expect(registry.registerVersion('LOT-01', hash))
      .to.emit(registry, 'VersionRegistered').withArgs('LOT-01', hash, 1, anyValue, owner.address);
    expect(await registry.getHistoryCount('LOT-01')).to.equal(1);
    const saved = await registry.getVersion('LOT-01', 1);
    expect(saved.dataHash).to.equal(hash);
    expect(saved.registeredBy).to.equal(owner.address);
  });

  it('requires the owner to allow additional writers', async function () {
    const { registry, owner, writer, outsider } = await deploy();
    const hash = ethers.keccak256(ethers.toUtf8Bytes('hash'));
    await expect(registry.connect(outsider).registerVersion('LOT-02', hash)).to.be.revertedWith('writer only');
    await expect(registry.connect(writer).registerVersion('LOT-02', hash)).to.be.revertedWith('writer only');
    await registry.connect(owner).setWriter(writer.address, true);
    await expect(registry.connect(writer).registerVersion('LOT-02', hash)).to.emit(registry, 'VersionRegistered');
  });

  it('rejects empty codes, empty hashes and missing versions', async function () {
    const { registry } = await deploy();
    await expect(registry.registerVersion('', ethers.ZeroHash)).to.be.revertedWith('invalid code');
    await expect(registry.registerVersion('LOT-03', ethers.ZeroHash)).to.be.revertedWith('empty hash');
    await expect(registry.getVersion('LOT-03', 1)).to.be.revertedWith('version not found');
  });
});

const anyValue = require('@nomicfoundation/hardhat-chai-matchers/withArgs').anyValue;
