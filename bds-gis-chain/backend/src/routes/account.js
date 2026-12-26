const express = require('express');
const pool = require('../db');
const { registerPropertyVersion } = require('../propertyVersions');
const { recordAudit } = require('../audit');
const blockchainUpgrade = require('../blockchainUpgrade');
const router = express.Router();

const propertyFields = `p.id,p.code,p.address,p.owner_name,p.area,p.type,p.price,p.image_path,p.created_at,p.updated_at,
  ST_AsGeoJSON(p.location)::json AS location,ST_AsGeoJSON(p.boundary)::json AS boundary`;

router.get('/saved', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT ${propertyFields},s.saved_at AS activity_at FROM saved_properties s
      JOIN properties p ON p.id=s.property_id WHERE s.user_id=$1 AND p.deleted_at IS NULL ORDER BY s.saved_at DESC`, [req.user.sub]);
    res.json({ ok: true, data: rows });
  } catch (error) { next(error); }
});

router.put('/saved/:code', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`INSERT INTO saved_properties(user_id,property_id)
      SELECT $1,id FROM properties WHERE code=$2 AND deleted_at IS NULL
      ON CONFLICT(user_id,property_id) DO UPDATE SET saved_at=now() RETURNING property_id`, [req.user.sub, req.params.code]);
    if (!rows[0]) return res.status(404).json({ ok: false, message: 'Không tìm thấy hồ sơ.' });
    res.json({ ok: true, data: { saved: true } });
  } catch (error) { next(error); }
});

router.delete('/saved/:code', async (req, res, next) => {
  try {
    await pool.query('DELETE FROM saved_properties s USING properties p WHERE s.property_id=p.id AND s.user_id=$1 AND p.code=$2', [req.user.sub, req.params.code]);
    res.json({ ok: true, data: { saved: false } });
  } catch (error) { next(error); }
});

router.get('/recent', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT ${propertyFields},r.last_viewed_at AS activity_at FROM recent_properties r
      JOIN properties p ON p.id=r.property_id WHERE r.user_id=$1 AND p.deleted_at IS NULL
      ORDER BY r.last_viewed_at DESC LIMIT 100`, [req.user.sub]);
    res.json({ ok: true, data: rows });
  } catch (error) { next(error); }
});

router.post('/recent/merge', async (req, res, next) => {
  try {
    const codes = Array.isArray(req.body?.codes) ? [...new Set(req.body.codes.filter((code) => typeof code === 'string').slice(0, 100))] : [];
    if (codes.length) await pool.query(`INSERT INTO recent_properties(user_id,property_id,last_viewed_at)
      SELECT $1,p.id,now() - ((incoming.ordinality - 1) * interval '1 second')
      FROM unnest($2::text[]) WITH ORDINALITY AS incoming(code,ordinality)
      JOIN properties p ON p.code=incoming.code AND p.deleted_at IS NULL
      ON CONFLICT(user_id,property_id) DO UPDATE SET last_viewed_at=GREATEST(recent_properties.last_viewed_at,EXCLUDED.last_viewed_at)`, [req.user.sub, codes]);
    res.json({ ok: true, data: { merged: codes.length } });
  } catch (error) { next(error); }
});

router.put('/recent/:code', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`INSERT INTO recent_properties(user_id,property_id)
      SELECT $1,id FROM properties WHERE code=$2 AND deleted_at IS NULL
      ON CONFLICT(user_id,property_id) DO UPDATE SET last_viewed_at=now() RETURNING property_id`, [req.user.sub, req.params.code]);
    if (!rows[0]) return res.status(404).json({ ok: false, message: 'Không tìm thấy hồ sơ.' });
    res.json({ ok: true, data: { recorded: true } });
  } catch (error) { next(error); }
});

router.delete('/recent/:code', async (req, res, next) => {
  try {
    await pool.query(`DELETE FROM recent_properties r USING properties p
      WHERE r.property_id=p.id AND r.user_id=$1 AND p.code=$2`, [req.user.sub, req.params.code]);
    res.json({ ok: true, data: { removed: true } });
  } catch (error) { next(error); }
});

router.get('/inquiries/received', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT i.id,i.created_at,
        p.id AS property_id,p.code,p.address,p.type,p.price,p.listing_status,
        u.id AS interested_user_id,u.username AS interested_username,
        active_transfer.id AS pending_transfer_id,active_transfer.buyer_user_id AS pending_buyer_user_id,
        active_transfer.pending_chain_status,active_transfer.pending_expires_at,
        active_buyer.username AS pending_buyer_username
      FROM property_inquiries i
      JOIN properties p ON p.id=i.property_id
      JOIN users u ON u.id=i.interested_user_id
      LEFT JOIN LATERAL (
        SELECT t.id,t.buyer_user_id,t.chain_status AS pending_chain_status,t.expires_at AS pending_expires_at FROM property_transfers t
        WHERE t.property_id=p.id AND t.status='pending_buyer' LIMIT 1
      ) active_transfer ON TRUE
      LEFT JOIN users active_buyer ON active_buyer.id=active_transfer.buyer_user_id
      WHERE p.current_owner_id=$1 AND p.deleted_at IS NULL AND i.status='pending'
      ORDER BY i.created_at DESC,i.id DESC`, [req.user.sub]);
    res.json({ ok: true, data: rows });
  } catch (error) { next(error); }
});

router.post('/inquiries/received/:id/decline', async (req,res,next)=>{
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({ok:false,error:{code:'INVALID_ID',message:'Mã yêu cầu không hợp lệ.'}});
  const client=await pool.connect();let result;
  try{
    await client.query('BEGIN');
    const owned=await client.query(`SELECT p.id AS property_id,p.code FROM property_inquiries i
      JOIN properties p ON p.id=i.property_id
      WHERE i.id=$1 AND p.current_owner_id=$2 AND p.deleted_at IS NULL FOR UPDATE OF p`,[id,req.user.sub]);
    if(!owned.rows[0]){await client.query('ROLLBACK');return res.status(404).json({ok:false,error:{code:'NOT_FOUND',message:'Không tìm thấy yêu cầu mua đang chờ trên hồ sơ của bạn.'}});}
    result=await client.query(`UPDATE property_inquiries SET status='declined'
      WHERE id=$1 AND property_id=$2 AND status='pending' RETURNING id,interested_user_id`,[id,owned.rows[0].property_id]);
    if(!result.rows[0]){await client.query('ROLLBACK');return res.status(409).json({ok:false,error:{code:'INQUIRY_NOT_PENDING',message:'Yêu cầu này không còn chờ xử lý.'}});}
    await client.query('COMMIT');
    await recordAudit(req,{action:'inquiry_decline',entityType:'property',entityId:owned.rows[0].property_id,summary:`Từ chối yêu cầu mua hồ sơ ${owned.rows[0].code}`,metadata:{inquiryId:id,interestedUserId:result.rows[0].interested_user_id}});
    res.json({ok:true,data:{declined:true}});
  }catch(error){await client.query('ROLLBACK').catch(()=>{});next(error);}finally{client.release();}
});

router.get('/transfers/pending', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT t.id AS transfer_id,t.status,t.created_at,t.chain_status,t.expires_at,
        p.id AS property_id,p.code,p.address,p.type,p.area,p.price,p.image_path,
        u.username AS seller_username
      FROM property_transfers t JOIN properties p ON p.id=t.property_id
      LEFT JOIN users u ON u.id=t.seller_user_id
      WHERE t.buyer_user_id=$1 AND t.status='pending_buyer' AND t.chain_status='confirmed' AND p.deleted_at IS NULL
      ORDER BY t.created_at DESC,t.id DESC`,[req.user.sub]);
    res.json({ok:true,data:rows});
  } catch(error){next(error);}
});

router.get('/blockchain-operations/pending', async (req,res,next)=>{
  try{
    const {rows}=await pool.query(`SELECT btrim(o.operation_id) AS "operationId",o.transfer_id AS "transferId",o.tx_hash AS "txHash",o.operation_type AS action,o.status
      FROM blockchain_operations o LEFT JOIN property_transfers t ON t.id=o.transfer_id
      WHERE (o.actor_user_id=$1 OR (o.operation_type='propose' AND t.buyer_user_id=$1)) AND o.transfer_id IS NOT NULL AND o.tx_hash IS NOT NULL
        AND o.status IN ('submitted','sync_required') ORDER BY o.created_at`,[req.user.sub]);
    res.json({ok:true,data:rows});
  }catch(error){next(error);}
});

router.get('/transfers/sold', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT t.id AS transfer_id,t.completed_at,t.chain_key,t.chain_status,t.chain_message,
        t.transfer_hash,t.chain_version,t.tx_hash,p.id AS property_id,p.code,p.address,p.type,p.area,p.price,p.image_path,
        u.username AS buyer_username
      FROM property_transfers t JOIN properties p ON p.id=t.property_id
      LEFT JOIN users u ON u.id=t.buyer_user_id
      WHERE t.seller_user_id=$1 AND t.status='completed'
      ORDER BY t.completed_at DESC,t.id DESC`,[req.user.sub]);
    res.json({ok:true,data:rows});
  } catch(error){next(error);}
});

router.post('/transfers/:id/prepare', async (req,res,next)=>{
  const id=Number(req.params.id); const action=req.body?.action;
  if(!Number.isSafeInteger(id)||id<1||!['propose','accept','reject','cancel','expire'].includes(action))return res.status(400).json({ok:false,error:{code:'INVALID_ACTION',message:'Thao tác chuyển nhượng không hợp lệ.'}});
  try{
    const {rows}=await pool.query(`SELECT t.*,p.code,p.current_owner_id,
        COALESCE(seller_wallet.wallet_address,seller.wallet_address) AS seller_wallet,seller_wallet.verified_at AS seller_wallet_verified,
        COALESCE(buyer_wallet.wallet_address,buyer.wallet_address) AS buyer_wallet,buyer_wallet.verified_at AS buyer_wallet_verified
      FROM property_transfers t JOIN properties p ON p.id=t.property_id
      LEFT JOIN users seller ON seller.id=t.seller_user_id LEFT JOIN users buyer ON buyer.id=t.buyer_user_id
      LEFT JOIN verified_user_wallets seller_wallet ON seller_wallet.user_id=seller.id
      LEFT JOIN verified_user_wallets buyer_wallet ON buyer_wallet.user_id=buyer.id
      WHERE t.id=$1 AND p.deleted_at IS NULL`,[id]);
    const transfer=rows[0];
    if(!transfer)return res.status(404).json({ok:false,error:{code:'NOT_FOUND',message:'Không tìm thấy đề nghị chuyển nhượng.'}});
    if(action==='propose'){
      if(Number(transfer.seller_user_id)!==Number(req.user.sub))return res.status(403).json({ok:false,error:{code:'NOT_SELLER',message:'Chỉ người bán mới ký đề nghị.'}});
      if(transfer.chain_status!=='awaiting_wallet'||!transfer.operation_id)return res.status(409).json({ok:false,error:{code:'PROPOSAL_NOT_AWAITING_SIGNATURE',message:'Đề nghị không còn chờ chữ ký người bán.'}});
      if(!transfer.seller_wallet_verified||!transfer.seller_wallet||!transfer.buyer_wallet_verified||!transfer.buyer_wallet)return res.status(409).json({ok:false,error:{code:'WALLET_LINK_REQUIRED',message:'Cả người bán và người mua cần xác minh ví MetaMask.'}});
      const chain=await blockchainUpgrade.status();
      if(!chain.transferReady)return res.status(503).json({ok:false,error:{code:'TRANSFER_CONTRACT_NOT_READY',message:'Contract chuyển nhượng không khớp node/deployment hiện tại.'}});
      // Retry idempotent manager initialization here if the original request was
      // interrupted after creating the DB transfer but before the chain setup completed.
      let init=await pool.query(`SELECT operation_id,tx_hash FROM blockchain_operations
        WHERE transfer_id=$1 AND operation_type='initialize' ORDER BY created_at DESC LIMIT 1`,[id]);
      if(!init.rows[0]){
        const initializationId=blockchainUpgrade.opaqueId();
        await pool.query(`INSERT INTO blockchain_operations(operation_id,operation_type,property_id,transfer_id,actor_user_id,chain_id,contract_address,deployment_id)
          VALUES($1,'initialize',$2,$3,$4,$5,$6,$7)`,[initializationId,transfer.property_id,id,req.user.sub,chain.chainId,chain.transferAddress,chain.deploymentId]);
        init={rows:[{operation_id:initializationId,tx_hash:null}]};
      }
      try{
        const initialized=await blockchainUpgrade.initializeManager(transfer.property_key.trim(),transfer.seller_wallet,async(txHash)=>{
          await pool.query(`UPDATE blockchain_operations SET tx_hash=$2,status='submitted',updated_at=now() WHERE operation_id=$1`,[init.rows[0].operation_id,txHash]);
        });
        await pool.query(`UPDATE blockchain_operations SET status='confirmed',block_number=COALESCE($2,block_number),error_message=NULL,updated_at=now() WHERE operation_id=$1`,[init.rows[0].operation_id,initialized.blockNumber||null]);
        await pool.query('UPDATE property_chain_keys SET manager_initialized=TRUE WHERE property_id=$1',[transfer.property_id]);
      }catch(initError){
        await pool.query(`UPDATE blockchain_operations SET status=CASE WHEN tx_hash IS NULL THEN 'failed' ELSE 'sync_required' END,
          error_message='Khởi tạo người quản lý trên chain cần được thử lại.',updated_at=now() WHERE operation_id=$1`,[init.rows[0].operation_id]).catch(()=>{});
        return res.status(409).json({ok:false,error:{code:'CHAIN_MANAGER_INIT_FAILED',message:initError.message||'Chưa khởi tạo được ví quản lý trên contract.'}});
      }
      res.json({ok:true,data:{operationId:transfer.operation_id.trim(),action,transferId:id,transferKey:transfer.transfer_key.trim(),propertyKey:transfer.property_key.trim(),actorAddress:transfer.seller_wallet,buyerAddress:transfer.buyer_wallet,chainId:chain.chainId,contractAddress:chain.transferAddress,deploymentId:chain.deploymentId,abi:blockchainUpgrade.TRANSFER_ABI}});
      return;
    }
    if(transfer.status!=='pending_buyer'||transfer.chain_status!=='confirmed')return res.status(409).json({ok:false,error:{code:'TRANSFER_NOT_ONCHAIN_PENDING',message:'Đề nghị chưa được xác nhận trên chain hoặc đã kết thúc.'}});
    if(action==='accept'||action==='reject'){
      if(Number(transfer.buyer_user_id)!==Number(req.user.sub))return res.status(403).json({ok:false,error:{code:'NOT_BUYER',message:'Chỉ người mua được chọn mới có thể thực hiện thao tác này.'}});
      if(!transfer.buyer_wallet_verified||!transfer.buyer_wallet)return res.status(409).json({ok:false,error:{code:'WALLET_LINK_REQUIRED',message:'Người mua cần liên kết MetaMask trước.'}});
    }else if(action==='cancel'){
      if(Number(transfer.seller_user_id)!==Number(req.user.sub))return res.status(403).json({ok:false,error:{code:'NOT_SELLER',message:'Chỉ người bán mới được hủy đề nghị.'}});
      if(!transfer.seller_wallet_verified||!transfer.seller_wallet)return res.status(409).json({ok:false,error:{code:'WALLET_LINK_REQUIRED',message:'Người bán cần liên kết MetaMask trước.'}});
    }else{
      const state=await blockchainUpgrade.readTransferState(transfer.transfer_key.trim());
      if(state.status!==1||state.blockTimestamp<=state.expiresAt)return res.status(409).json({ok:false,error:{code:'OFFER_NOT_EXPIRED',message:'Đề nghị chưa hết hạn trên thời gian của blockchain.'}});
    }
    const chain=await blockchainUpgrade.status();
    if(!chain.transferReady)return res.status(503).json({ok:false,error:{code:'TRANSFER_CONTRACT_NOT_READY',message:'Contract chuyển nhượng không khớp node/deployment hiện tại.'}});
    const actorAddress=action==='accept'||action==='reject'?transfer.buyer_wallet:action==='cancel'?transfer.seller_wallet:null;
    if(!actorAddress && action!=='expire')return res.status(409).json({ok:false,error:{code:'WALLET_LINK_REQUIRED',message:'Cần liên kết MetaMask để gửi thao tác.'}});
    const operationId=blockchainUpgrade.opaqueId();
    await pool.query(`INSERT INTO blockchain_operations(operation_id,operation_type,property_id,transfer_id,actor_user_id,chain_id,contract_address,deployment_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[operationId,action,transfer.property_id,id,req.user.sub,chain.chainId,chain.transferAddress,chain.deploymentId]);
    res.json({ok:true,data:{operationId,action,transferId:id,transferKey:transfer.transfer_key.trim(),propertyKey:transfer.property_key.trim(),actorAddress,buyerAddress:transfer.buyer_wallet,chainId:chain.chainId,contractAddress:chain.transferAddress,deploymentId:chain.deploymentId,abi:blockchainUpgrade.TRANSFER_ABI}});
  }catch(error){next(error);}
});

router.post('/transfers/:id/submit', async (req,res,next)=>{
  const id=Number(req.params.id);const operationId=String(req.body?.operationId||'');const txHash=String(req.body?.txHash||'').toLowerCase();
  if(!Number.isSafeInteger(id)||id<1||!/^0x[0-9a-f]{64}$/.test(operationId)||!/^0x[0-9a-f]{64}$/.test(txHash))return res.status(400).json({ok:false,error:{code:'INVALID_TRANSACTION',message:'Mã thao tác hoặc transaction hash không hợp lệ.'}});
  try{
    const {rows}=await pool.query(`UPDATE blockchain_operations SET tx_hash=$3,status='submitted',updated_at=now()
      WHERE operation_id=$1 AND transfer_id=$2 AND actor_user_id=$4 AND (tx_hash IS NULL OR lower(tx_hash)=lower($3))
      RETURNING operation_type`,[operationId,id,txHash,req.user.sub]);
    if(!rows[0])return res.status(409).json({ok:false,error:{code:'OPERATION_NOT_FOUND',message:'Không tìm thấy thao tác chờ của tài khoản này hoặc mã giao dịch khác đã được ghi.'}});
    const field=rows[0].operation_type==='propose'?'proposal_tx_hash':'response_tx_hash';
    await pool.query(`UPDATE property_transfers SET ${field}=COALESCE(${field},$2),sync_status='pending' WHERE id=$1`,[id,txHash]);
    res.status(202).json({ok:true,data:{submitted:true,operationId,txHash}});
  }catch(error){next(error);}
});

router.post('/transfers/:id/sync', async (req,res,next)=>{
  const id=Number(req.params.id);const operationId=String(req.body?.operationId||'');const requestedHash=String(req.body?.txHash||'').toLowerCase();
  if(!Number.isSafeInteger(id)||id<1||!/^0x[0-9a-f]{64}$/.test(operationId))return res.status(400).json({ok:false,error:{code:'INVALID_OPERATION',message:'Mã thao tác không hợp lệ.'}});
  let operation,transfer,property,chainReceipt;
  try{
    const result=await pool.query(`SELECT o.*,t.status AS transfer_status,t.chain_status AS transfer_chain_status,t.transfer_key,t.property_key,t.seller_user_id,t.buyer_user_id,t.property_id,t.expires_at,t.proposal_tx_hash,t.response_tx_hash,
        COALESCE(seller_wallet.wallet_address,seller.wallet_address) AS seller_wallet,COALESCE(buyer_wallet.wallet_address,buyer.wallet_address) AS buyer_wallet,
        COALESCE(actor_wallet.wallet_address,actor_user.wallet_address) AS actor_wallet,p.current_owner_id,p.code,p.address,p.owner_name,p.area,p.type,p.price,p.description,p.document_status,p.listing_status,
        ST_AsGeoJSON(p.location)::json AS location,ST_AsGeoJSON(p.boundary)::json AS boundary
      FROM blockchain_operations o JOIN property_transfers t ON t.id=o.transfer_id JOIN properties p ON p.id=t.property_id
      LEFT JOIN users seller ON seller.id=t.seller_user_id LEFT JOIN users buyer ON buyer.id=t.buyer_user_id LEFT JOIN users actor_user ON actor_user.id=o.actor_user_id
      LEFT JOIN verified_user_wallets seller_wallet ON seller_wallet.user_id=seller.id LEFT JOIN verified_user_wallets buyer_wallet ON buyer_wallet.user_id=buyer.id
      LEFT JOIN verified_user_wallets actor_wallet ON actor_wallet.user_id=actor_user.id
      WHERE o.operation_id=$1 AND o.transfer_id=$2 AND p.deleted_at IS NULL
        AND (o.actor_user_id=$3 OR (o.operation_type='propose' AND t.buyer_user_id=$3))`,[operationId,id,req.user.sub]);
    operation=result.rows[0];
    if(!operation)return res.status(404).json({ok:false,error:{code:'OPERATION_NOT_FOUND',message:'Không tìm thấy thao tác blockchain.'}});
    transfer=operation;
    if(operation.status==='confirmed'){
      const saved=await pool.query(`SELECT id,code,address,owner_name,area,type,price,listing_status,description,document_status,
        ST_AsGeoJSON(location)::json AS location,ST_AsGeoJSON(boundary)::json AS boundary FROM properties WHERE id=$1`,[operation.property_id]);
      const propertySync=await registerPropertyVersion(saved.rows[0]);
      return res.json({ok:true,data:{alreadySynced:true,status:operation.transfer_status,propertyBlockchain:propertySync}});
    }
    const txHash=(requestedHash||operation.tx_hash||'').toLowerCase();
    if(!/^0x[0-9a-f]{64}$/.test(txHash))return res.status(409).json({ok:false,error:{code:'TRANSACTION_HASH_REQUIRED',message:'Hãy gửi transaction hash để đồng bộ.'}});
    if(operation.tx_hash&&operation.tx_hash.toLowerCase()!==txHash)return res.status(409).json({ok:false,error:{code:'TRANSACTION_HASH_MISMATCH',message:'Transaction hash không khớp mã thao tác đã lưu.'}});
    if(!operation.tx_hash){
      await pool.query(`UPDATE blockchain_operations SET tx_hash=$2,status='submitted',updated_at=now() WHERE operation_id=$1 AND (tx_hash IS NULL OR lower(tx_hash)=lower($2))`,[operationId,txHash]);
      await pool.query(`UPDATE property_transfers SET ${operation.operation_type==='propose'?'proposal_tx_hash':'response_tx_hash'}=COALESCE(${operation.operation_type==='propose'?'proposal_tx_hash':'response_tx_hash'},$2),sync_status='pending' WHERE id=$1`,[id,txHash]);
    }
    const actor=operation.actor_user_id===operation.seller_user_id?operation.seller_wallet:operation.actor_user_id===operation.buyer_user_id?operation.buyer_wallet:operation.actor_wallet;
    chainReceipt=await blockchainUpgrade.verifyTransferReceipt({txHash,action:operation.operation_type,operationId,transferKey:operation.transfer_key.trim(),propertyKey:operation.property_key.trim(),actorAddress:actor,buyerAddress:operation.buyer_wallet});
    if(chainReceipt.pending)return res.status(202).json({ok:true,data:{status:'submitted',message:'Giao dịch đang chờ được ghi vào block.',txHash}});
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const locked=await client.query('SELECT * FROM property_transfers WHERE id=$1 FOR UPDATE',[id]);
      const currentTransfer=locked.rows[0];
      if(!currentTransfer||currentTransfer.status!=='pending_buyer')throw Object.assign(new Error('Đề nghị đã được xử lý bởi thao tác khác.'),{status:409,code:'TRANSFER_NOT_PENDING'});
      if(operation.operation_type==='propose'){
        const current=await client.query('SELECT current_owner_id FROM properties WHERE id=$1 FOR UPDATE',[operation.property_id]);
        if(Number(current.rows[0]?.current_owner_id)!==Number(operation.seller_user_id))throw Object.assign(new Error('Người quản lý hồ sơ đã đổi.'),{status:409,code:'OWNER_CHANGED'});
        await client.query(`UPDATE property_transfers SET chain_status='confirmed',chain_message=NULL,expires_at=to_timestamp($2),
          chain_id=$3,contract_address=$4,deployment_id=$5,block_number=$6,log_index=$7,sync_status='pending' WHERE id=$1`,[id,chainReceipt.expiresAt,chainReceipt.chainId,chainReceipt.contractAddress,chainReceipt.deploymentId,chainReceipt.blockNumber,chainReceipt.logIndex]);
        await client.query(`UPDATE properties SET listing_status='closed',updated_at=now() WHERE id=$1`,[operation.property_id]);
      }else{
        const statusMap={accept:'completed',reject:'declined',cancel:'cancelled',expire:'expired'};
        const next=statusMap[operation.operation_type];
        if(!next)throw new Error('Thao tác blockchain không được hỗ trợ.');
        await client.query(`UPDATE property_transfers SET status=$2,chain_status=$3,chain_message=NULL,responded_at=now(),completed_at=CASE WHEN $2::varchar='completed' THEN now() ELSE completed_at END,
          chain_id=$4,contract_address=$5,deployment_id=$6,block_number=$7,log_index=$8,sync_status='pending' WHERE id=$1`,[id,next,operation.operation_type==='expire'?'expired':'confirmed',chainReceipt.chainId,chainReceipt.contractAddress,chainReceipt.deploymentId,chainReceipt.blockNumber,chainReceipt.logIndex]);
        if(operation.operation_type==='accept'){
          await client.query(`UPDATE properties SET current_owner_id=$2,listing_status='sold',updated_at=now() WHERE id=$1`,[operation.property_id,operation.buyer_user_id]);
          await client.query("UPDATE property_inquiries SET status='declined' WHERE property_id=$1 AND status='pending'",[operation.property_id]);
        }else{
          await client.query(`UPDATE properties SET listing_status='open',updated_at=now() WHERE id=$1 AND current_owner_id=$2`,[operation.property_id,operation.seller_user_id]);
        }
      }
      await client.query(`UPDATE blockchain_operations SET status='confirmed',block_number=$2,log_index=$3,updated_at=now() WHERE operation_id=$1`,[operationId,chainReceipt.blockNumber,chainReceipt.logIndex]);
      if(operation.operation_type==='accept'){
        await client.query(`UPDATE blockchain_operations SET status='failed',error_message='Thao tác chờ khác hết hiệu lực vì hồ sơ đã được chuyển.',updated_at=now()
          WHERE transfer_id=$1 AND operation_id<>$2 AND status='awaiting_wallet'`,[id,operationId]);
      }
      const saved=await client.query(`SELECT id,code,address,owner_name,area,type,price,description,document_status,listing_status,
        ST_AsGeoJSON(location)::json AS location,ST_AsGeoJSON(boundary)::json AS boundary FROM properties WHERE id=$1`,[operation.property_id]);
      property=saved.rows[0];
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
    const propertyBlockchain=await registerPropertyVersion(property);
    await pool.query(`UPDATE property_transfers SET sync_status=$2,chain_message=$3 WHERE id=$1`,[id,propertyBlockchain.status==='confirmed'?'synced':'sync_required',propertyBlockchain.status==='confirmed'?null:propertyBlockchain.message||'Phiên bản trạng thái cần đồng bộ']);
    await recordAudit(req,{action:`transfer_${operation.operation_type}`,entityType:'property',entityId:operation.property_id,summary:`${operation.operation_type} chuyển hồ sơ ${property.code}`,metadata:{transferId:id,operationId,txHash}});
    res.json({ok:true,data:{status:operation.operation_type==='propose'?'pending_buyer':{accept:'completed',reject:'declined',cancel:'cancelled',expire:'expired'}[operation.operation_type],txHash,blockNumber:chainReceipt.blockNumber,propertyBlockchain,syncStatus:propertyBlockchain.status==='confirmed'?'synced':'sync_required'}});
  }catch(error){next(error);}
});

router.post('/transfers/:id/respond', (_req,res)=>res.status(410).json({ok:false,error:{code:'WALLET_SIGNATURE_REQUIRED',message:'Luồng xác nhận cũ đã tắt. Hãy dùng giao dịch ký bằng MetaMask.'}}));
router.post('/transfers/:id/cancel', (_req,res)=>res.status(410).json({ok:false,error:{code:'WALLET_SIGNATURE_REQUIRED',message:'Luồng hủy cũ đã tắt. Hãy dùng giao dịch ký bằng MetaMask.'}}));

module.exports = router;
