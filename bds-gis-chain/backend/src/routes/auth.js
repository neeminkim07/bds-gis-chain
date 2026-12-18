const express = require('express');
const pool = require('../db');
const { createToken, hashPassword, requireAuth, verifyPassword } = require('../auth');
const crypto = require('crypto');
const { ethers } = require('ethers');

const router = express.Router();
const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,50}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN = 12;
const PASSWORD_MAX = 128;

function invalid(res, message, details) {
  return res.status(400).json({ ok: false, message, error: { code: 'VALIDATION_ERROR', message, ...(details ? { details } : {}) } });
}

router.post('/register', async (req, res, next) => {
  const { username, password } = req.body || {};
  const emailInput = req.body?.email;
  const email = typeof emailInput === 'string' ? emailInput.trim().toLowerCase() : null;

  if (typeof username !== 'string' || !USERNAME_RE.test(username.trim())) {
    return invalid(res, 'username phải dài 3–50 ký tự và chỉ chứa chữ cái, số, dấu chấm, gạch ngang hoặc gạch dưới');
  }
  if (emailInput != null && (typeof emailInput !== 'string' || email.length > 254 || !EMAIL_RE.test(email))) {
    return invalid(res, 'email không đúng định dạng hoặc vượt quá 254 ký tự');
  }
  if (typeof password !== 'string' || password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
    return invalid(res, `password phải dài từ ${PASSWORD_MIN} đến ${PASSWORD_MAX} ký tự`);
  }

  try {
    const passwordHash = await hashPassword(password);
    const { rows } = await pool.query(
      `INSERT INTO users (username, email, password_hash, role)
       VALUES ($1, $2, $3, 'User')
       RETURNING id, username, email, role, created_at`,
      [username.trim().toLowerCase(), email, passwordHash],
    );
    const user = rows[0];
    return res.status(201).json({ ok: true, message: 'Tạo tài khoản thành công', data: { user } });
  } catch (error) {
    if (error.code === '23505') {
      const isEmail = String(error.constraint || '').includes('email');
      return res.status(409).json({
        ok: false,
        message: isEmail ? 'Email đã được sử dụng' : 'Tên đăng nhập đã được sử dụng',
        error: {
          code: isEmail ? 'EMAIL_EXISTS' : 'USERNAME_EXISTS',
          message: isEmail ? 'Email đã được sử dụng' : 'Tên đăng nhập đã được sử dụng',
        },
      });
    }
    return next(error);
  }
});

router.post('/login', async (req, res, next) => {
  const identifier = typeof req.body?.username === 'string'
    ? req.body.username.trim()
    : typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const { password } = req.body || {};
  if (!identifier || typeof password !== 'string' || !password) return invalid(res, 'Cần username hoặc email và password');

  try {
    const { rows } = await pool.query(
      `SELECT users.id, users.username, users.email, to_jsonb(users)->>'avatar_data' AS avatar_data,
         COALESCE(verified_user_wallets.wallet_address,users.wallet_address) AS wallet_address,verified_user_wallets.verified_at AS wallet_verified_at,
         users.password_hash, users.role, users.is_active
       FROM users LEFT JOIN verified_user_wallets ON verified_user_wallets.user_id=users.id
       WHERE lower(username) = lower($1) OR lower(email) = lower($1)
       LIMIT 1`,
      [identifier],
    );
    const user = rows[0];
    const passwordMatches = user ? await verifyPassword(password, user.password_hash) : false;
    if (!passwordMatches || !user.is_active || !['Admin', 'User'].includes(user.role)) {
      const message = 'Thông tin đăng nhập không chính xác hoặc tài khoản không hợp lệ';
      return res.status(401).json({ ok: false, message, error: { code: 'INVALID_CREDENTIALS', message } });
    }

    const token = createToken(user);
    const safeUser = { id: user.id, username: user.username, email: user.email, avatar_data: user.avatar_data, wallet_address: user.wallet_address, wallet_verified_at: user.wallet_verified_at, role: user.role };
    return res.json({
      ok: true,
      message: 'Đăng nhập thành công',
      token,
      token_type: 'Bearer',
      expires_in: 3600,
      user: safeUser,
      data: { token, token_type: 'Bearer', expires_in: 3600, user: safeUser },
    });
  } catch (error) {
    if (error.code === 'CONFIG_ERROR') return res.status(500).json({ ok: false, message: error.message, error: { code: error.code, message: error.message } });
    return next(error);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT users.id,users.username,users.email,to_jsonb(users)->>'avatar_data' AS avatar_data,users.role,
        COALESCE(verified_user_wallets.wallet_address,users.wallet_address) AS wallet_address,verified_user_wallets.verified_at AS wallet_verified_at,users.is_active,users.created_at
      FROM users LEFT JOIN verified_user_wallets ON verified_user_wallets.user_id=users.id WHERE users.id=$1`, [req.user.sub]);
    if (!rows[0]) return res.status(401).json({ ok: false, message: 'Tài khoản không còn tồn tại', error: { code: 'UNAUTHORIZED', message: 'Tài khoản không còn tồn tại' } });
    return res.json({ ok: true, data: { user: rows[0] } });
  } catch (error) { return next(error); }
});

router.get('/wallet/config', requireAuth, async (_req, res) => {
  const { status } = require('../blockchainUpgrade');
  const chain = await status();
  res.json({ ok: true, data: { chainId: chain.chainId || process.env.BLOCKCHAIN_CHAIN_ID || '31337', networkReady: chain.connected && (chain.transferReady || chain.versionReady) } });
});

router.post('/wallet/challenge', requireAuth, async (req, res, next) => {
  try {
    const nonce = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    await pool.query(`INSERT INTO wallet_link_challenges(user_id,nonce,expires_at)
      VALUES($1,$2,$3)`, [req.user.sub, nonce, expiresAt]);
    const message = `GIS·CHAIN liên kết ví MetaMask\nTài khoản: ${req.user.sub}\nNonce: ${nonce}\nHết hạn: ${expiresAt.toISOString()}\n\nYêu cầu này không tạo giao dịch và không yêu cầu khóa riêng.`;
    res.status(201).json({ ok: true, data: { nonce, message, expiresAt } });
  } catch (error) { next(error); }
});

router.post('/wallet/verify', requireAuth, async (req, res, next) => {
  const { nonce, walletAddress, signature } = req.body || {};
  if (typeof nonce !== 'string' || !/^[0-9a-f]{64}$/i.test(nonce) || typeof walletAddress !== 'string' || !ethers.isAddress(walletAddress) || typeof signature !== 'string') {
    return invalid(res, 'Cần nonce, địa chỉ ví và chữ ký MetaMask hợp lệ');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const challengeResult = await client.query(`SELECT * FROM wallet_link_challenges
      WHERE user_id=$1 AND nonce=$2 FOR UPDATE`, [req.user.sub, nonce]);
    const challenge = challengeResult.rows[0];
    if (!challenge || challenge.consumed_at || new Date(challenge.expires_at).getTime() <= Date.now()) {
      await client.query('ROLLBACK');
      return res.status(409).json({ ok: false, error: { code: 'WALLET_CHALLENGE_EXPIRED', message: 'Yêu cầu liên kết ví đã hết hạn hoặc đã được sử dụng. Hãy thử lại.' } });
    }
    const message = `GIS·CHAIN liên kết ví MetaMask\nTài khoản: ${req.user.sub}\nNonce: ${nonce}\nHết hạn: ${new Date(challenge.expires_at).toISOString()}\n\nYêu cầu này không tạo giao dịch và không yêu cầu khóa riêng.`;
    let recovered;
    try { recovered = ethers.verifyMessage(message, signature); }
    catch { recovered = null; }
    if (!recovered || recovered.toLowerCase() !== walletAddress.toLowerCase()) {
      await client.query('ROLLBACK');
      return res.status(400).json({ ok: false, error: { code: 'WALLET_SIGNATURE_INVALID', message: 'Chữ ký không khớp địa chỉ ví đã chọn.' } });
    }
    await client.query('UPDATE wallet_link_challenges SET consumed_at=now() WHERE id=$1', [challenge.id]);
    await client.query(`INSERT INTO verified_user_wallets(user_id,wallet_address,verified_at) VALUES($1,$2,now())
      ON CONFLICT(user_id) DO UPDATE SET wallet_address=EXCLUDED.wallet_address,verified_at=now()`, [req.user.sub, ethers.getAddress(walletAddress)]);
    const updated = await client.query(`UPDATE users SET wallet_address=$2 WHERE id=$1
      RETURNING id,username,email,role,wallet_address,is_active,created_at`, [req.user.sub, ethers.getAddress(walletAddress)]);
    await client.query('COMMIT');
    res.json({ ok: true, message: 'Đã liên kết và xác minh ví MetaMask.', data: { user: { ...updated.rows[0], wallet_verified_at: new Date().toISOString() } } });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') return res.status(409).json({ ok: false, error: { code: 'WALLET_ALREADY_LINKED', message: 'Ví này đã được liên kết với một tài khoản khác.' } });
    next(error);
  } finally { client.release(); }
});

router.patch('/me', requireAuth, async (req, res, next) => {
  const usernameInput = req.body?.username;
  const emailInput = req.body?.email;
  const username = typeof usernameInput === 'string' ? usernameInput.trim().toLowerCase() : '';
  const email = typeof emailInput === 'string' ? emailInput.trim().toLowerCase() || null : emailInput == null ? null : '';
  const updateEmail = emailInput !== undefined;
  if (!USERNAME_RE.test(username)) return invalid(res, 'username phải dài 3–50 ký tự và chỉ chứa chữ cái, số, dấu chấm, gạch ngang hoặc gạch dưới');
  if (email === '' || (email && (email.length > 254 || !EMAIL_RE.test(email)))) return invalid(res, 'email không đúng định dạng hoặc vượt quá 254 ký tự');

  try {
    const { rows } = await pool.query(`UPDATE users SET username=$2,email=CASE WHEN $4 THEN $3 ELSE email END WHERE id=$1
      RETURNING id,username,email,to_jsonb(users)->>'avatar_data' AS avatar_data,role,wallet_address,is_active,created_at`, [req.user.sub, username, email, updateEmail]);
    if (!rows[0]) return res.status(404).json({ ok: false, message: 'Không tìm thấy tài khoản', error: { code: 'NOT_FOUND', message: 'Không tìm thấy tài khoản' } });
    const wallet = await pool.query('SELECT wallet_address,verified_at AS wallet_verified_at FROM verified_user_wallets WHERE user_id=$1',[req.user.sub]);
    return res.json({ ok: true, message: 'Đã cập nhật hồ sơ', data: { user: { ...rows[0],wallet_address:wallet.rows[0]?.wallet_address||rows[0].wallet_address,wallet_verified_at:wallet.rows[0]?.wallet_verified_at||null } } });
  } catch (error) {
    if (error.code === '23505') {
      const isEmail = String(error.constraint || '').includes('email');
      const message = isEmail ? 'Email đã được sử dụng' : 'Tên đăng nhập đã được sử dụng';
      return res.status(409).json({ ok: false, message, error: { code: isEmail ? 'EMAIL_EXISTS' : 'USERNAME_EXISTS', message } });
    }
    return next(error);
  }
});

router.patch('/me/avatar', requireAuth, async (req, res, next) => {
  const avatar = req.body?.avatar;
  if (avatar !== null && typeof avatar !== 'string') return invalid(res, 'Ảnh đại diện không hợp lệ');
  if (typeof avatar === 'string') {
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(avatar);
    if (!match) return invalid(res, 'Ảnh đại diện phải là PNG, JPG hoặc WebP');
    const bytes = Buffer.from(match[2], 'base64');
    if (!bytes.length || bytes.length > 2 * 1024 * 1024) return invalid(res, 'Ảnh đại diện tối đa 2 MB');
  }
  try {
    const { rows } = await pool.query(`UPDATE users SET avatar_data=$2 WHERE id=$1
      RETURNING id,username,email,avatar_data,role,wallet_address,is_active,created_at`, [req.user.sub, avatar]);
    if (!rows[0]) return res.status(404).json({ ok: false, message: 'Không tìm thấy tài khoản', error: { code: 'NOT_FOUND', message: 'Không tìm thấy tài khoản' } });
    const wallet = await pool.query('SELECT wallet_address,verified_at AS wallet_verified_at FROM verified_user_wallets WHERE user_id=$1',[req.user.sub]);
    return res.json({ ok: true, message: avatar ? 'Đã cập nhật ảnh đại diện' : 'Đã xóa ảnh đại diện', data: { user: { ...rows[0],wallet_address:wallet.rows[0]?.wallet_address||rows[0].wallet_address,wallet_verified_at:wallet.rows[0]?.wallet_verified_at||null } } });
  } catch (error) { return next(error); }
});

router.patch('/me/password', requireAuth, async (req, res, next) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || !currentPassword || typeof newPassword !== 'string' || newPassword.length < PASSWORD_MIN || newPassword.length > PASSWORD_MAX) {
    return invalid(res, `Cần mật khẩu hiện tại và mật khẩu mới dài từ ${PASSWORD_MIN} đến ${PASSWORD_MAX} ký tự`);
  }
  try {
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id=$1', [req.user.sub]);
    if (!rows[0]) return res.status(404).json({ ok: false, message: 'Không tìm thấy tài khoản', error: { code: 'NOT_FOUND', message: 'Không tìm thấy tài khoản' } });
    if (!await verifyPassword(currentPassword, rows[0].password_hash)) {
      return res.status(400).json({ ok: false, message: 'Mật khẩu hiện tại không chính xác', error: { code: 'CURRENT_PASSWORD_INVALID', message: 'Mật khẩu hiện tại không chính xác' } });
    }
    const passwordHash = await hashPassword(newPassword);
    await pool.query('UPDATE users SET password_hash=$2 WHERE id=$1', [req.user.sub, passwordHash]);
    return res.json({ ok: true, message: 'Đã đổi mật khẩu thành công' });
  } catch (error) { return next(error); }
});

module.exports = router;
