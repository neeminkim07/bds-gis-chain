require('@nomicfoundation/hardhat-toolbox');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function archivedInitialDate() {
  const manifestPath = path.resolve(__dirname, 'chain-archive', 'manifest.json');
  if (!fs.existsSync(manifestPath)) return undefined;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const { integritySha256, ...payload } = manifest;
  const checksum = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  if (!integritySha256 || checksum !== integritySha256) {
    throw new Error('Hardhat archive manifest checksum is invalid; refusing to start with an untrusted genesis date.');
  }
  if (!Number.isSafeInteger(manifest.genesisTimestamp)) {
    throw new Error('Hardhat archive manifest has no valid genesis timestamp.');
  }
  return new Date(manifest.genesisTimestamp * 1000).toISOString();
}

const initialDate = archivedInitialDate();

// Mạng local: "npx hardhat node" mở nút blockchain tại http://127.0.0.1:8545 với 20 tài khoản có sẵn ETH giả.
/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: '0.8.24',
  networks: {
    hardhat: {
      chainId: 31337,
      hardfork: 'osaka',
      blockGasLimit: 60000000,
      mining: {
        auto: true,
        interval: 0,
        mempool: { order: 'fifo' },
      },
      accounts: {
        mnemonic: 'test test test test test test test test test test test junk',
        path: "m/44'/60'/0'/0",
        initialIndex: 0,
        count: 20,
        passphrase: '',
        accountsBalance: '10000000000000000000000',
      },
      ...(initialDate ? { initialDate } : {}),
    },
    localhost: { url: 'http://127.0.0.1:8545' },
  },
};
