import { BrowserProvider, Contract, isAddress } from 'ethers';

const STORAGE_KEY = 'bdsPendingBlockchainOperations';

function readLocal() {
  try { const value=JSON.parse(localStorage.getItem(STORAGE_KEY)||'[]'); return Array.isArray(value)?value:[]; }
  catch { return []; }
}

function writeLocal(items) { localStorage.setItem(STORAGE_KEY,JSON.stringify(items)); }

async function api(path, token, body) {
  const response=await fetch(path,{method:body?'POST':'GET',headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),Authorization:`Bearer ${token}`},...(body?{body:JSON.stringify(body)}:{})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data?.error?.message||data?.message||`Yêu cầu thất bại (HTTP ${response.status}).`);
  return data;
}

export async function submitBlockchainAction(actionData, token) {
  if(!actionData?.transferId || !isAddress(actionData.contractAddress || ''))throw new Error('Thiếu mã đề nghị hoặc địa chỉ contract. Hãy tải lại và thử ký lại.');
  if(actionData.action==='propose'&&!isAddress(actionData.buyerAddress || ''))throw new Error('Thiếu địa chỉ ví người mua. Hãy kiểm tra ví đã liên kết.');
  if(!window.ethereum)throw new Error('Cần MetaMask để ký giao dịch chuyển nhượng.');
  const provider=new BrowserProvider(window.ethereum);
  const network=await provider.getNetwork();
  if(network.chainId!==BigInt(actionData.chainId))throw new Error(`MetaMask đang ở chain ${network.chainId}; hãy chuyển sang Hardhat local (${actionData.chainId}).`);
  const signer=await provider.getSigner();
  const signerAddress=await signer.getAddress();
  if(actionData.actorAddress&&signerAddress.toLowerCase()!==actionData.actorAddress.toLowerCase())throw new Error('Tài khoản MetaMask đang chọn không khớp ví đã liên kết với tài khoản GIS·CHAIN.');
  const code=await provider.getCode(actionData.contractAddress);
  if(code==='0x')throw new Error('Contract chuyển nhượng chưa được deploy trên mạng MetaMask đang kết nối.');
  const contract=new Contract(actionData.contractAddress,actionData.abi,signer);
  const deployedId=await contract.deploymentId();
  if(deployedId.toLowerCase()!==actionData.deploymentId.toLowerCase())throw new Error('Deployment ID của MetaMask không khớp contract hiện tại. Hãy kiểm tra Hardhat node và deployment.');
  const send= {
    propose:()=>contract.propose(actionData.operationId,actionData.transferKey,actionData.propertyKey,actionData.buyerAddress),
    accept:()=>contract.accept(actionData.operationId,actionData.transferKey),
    reject:()=>contract.reject(actionData.operationId,actionData.transferKey),
    cancel:()=>contract.cancel(actionData.operationId,actionData.transferKey),
    expire:()=>contract.expire(actionData.operationId,actionData.transferKey),
  }[actionData.action];
  if(!send)throw new Error('Thao tác MetaMask không được hỗ trợ.');
  const tx=await send();
  const record={operationId:actionData.operationId,transferId:actionData.transferId,txHash:tx.hash,action:actionData.action,createdAt:new Date().toISOString()};
  writeLocal([...readLocal().filter((item)=>item.operationId!==record.operationId),record]);
  await api(`/api/account/transfers/${actionData.transferId}/submit`,token,{operationId:record.operationId,txHash:record.txHash});
  const receipt=await tx.wait(1);
  if(!receipt||receipt.status!==1)throw new Error(`Giao dịch ${record.txHash} chưa được xác nhận thành công.`);
  const synced=await api(`/api/account/transfers/${actionData.transferId}/sync`,token,{operationId:record.operationId,txHash:record.txHash});
  writeLocal(readLocal().filter((item)=>item.operationId!==record.operationId));
  return synced.data;
}

export async function syncPendingBlockchainOperations(token) {
  const local=readLocal();
  let operations=[];
  try { operations=(await api('/api/account/blockchain-operations/pending',token)).data||[]; } catch { /* Local hashes are still retried below. */ }
  const candidates=new Map();
  for(const item of [...operations,...local]) if(item.operationId&&item.txHash&&item.transferId)candidates.set(item.operationId,item);
  const results=[];
  for(const item of candidates.values()){
    try {
      await api(`/api/account/transfers/${item.transferId}/sync`,token,{operationId:item.operationId,txHash:item.txHash});
      results.push(item.operationId);
    } catch { /* Keep it visible for a later retry. */ }
  }
  if(results.length)writeLocal(readLocal().filter((item)=>!results.includes(item.operationId)));
  return results.length;
}
