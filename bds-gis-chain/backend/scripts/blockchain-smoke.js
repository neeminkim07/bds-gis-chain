const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const { hashProperty, readHistory, status, writeVersion } = require('../src/blockchain');

async function main() {
  const chain = await status();
  if (!chain.connected || !chain.contractReady || !chain.writerConfigured || !chain.writerAuthorized) {
    throw new Error('Local chain chưa sẵn sàng: cần node, contract, khóa ký và quyền writer.');
  }

  const code = `SMOKE-${Date.now().toString(36).toUpperCase()}`;
  const { hash } = hashProperty({ code, address: 'Local blockchain smoke check', type: 'house', area: 1 });
  const transaction = await writeVersion(code, hash);
  const history = await readHistory(code);
  const latest = history.at(-1);
  if (!latest || latest.dataHash !== hash || latest.version !== transaction.chainVersion) {
    throw new Error('Giao dịch đã gửi nhưng kết quả đọc lại không khớp.');
  }
  console.log(JSON.stringify({ ok: true, chainId: chain.chainId, contractAddress: chain.contractAddress, code, version: latest.version, txHash: transaction.txHash, dataHash: hash }, null, 2));
}

main().catch((error) => {
  console.error('Blockchain smoke check failed:', error.message || 'unknown error');
  process.exitCode = 1;
});
