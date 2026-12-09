const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,50}$/;

async function promoteFirstAdmin(pool, input) {
  const username = typeof input === 'string' ? input.trim() : '';
  if (!USERNAME_RE.test(username)) throw new Error('username phải dài 3–50 ký tự và chỉ chứa chữ cái, số, dấu chấm, gạch ngang hoặc gạch dưới.');

  const client = await pool.connect();
  let inTransaction = false;
  try {
    await client.query('BEGIN');
    inTransaction = true;
    // Khóa advisory ngăn hai tiến trình cùng tạo Admin đầu tiên.
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', [73124, 1]);

    const admins = await client.query("SELECT id FROM users WHERE role = 'Admin' AND is_active = TRUE LIMIT 1 FOR UPDATE");
    if (admins.rowCount) throw new Error('Đã có Admin hoạt động; từ chối bootstrap Admin đầu tiên.');

    // Chỉ nâng User đang hoạt động; script không tạo tài khoản hoặc đặt mật khẩu.
    const target = await client.query(
      'SELECT id FROM users WHERE lower(username) = lower($1) AND is_active = TRUE AND role = $2 FOR UPDATE',
      [username, 'User'],
    );
    if (!target.rows[0]) throw new Error('Không tìm thấy User đang hoạt động với username này.');

    const promoted = await client.query(
      "UPDATE users SET role = 'Admin' WHERE id = $1 AND role = 'User' AND is_active = TRUE RETURNING id, username, role",
      [target.rows[0].id],
    );
    if (!promoted.rows[0]) throw new Error('Không thể nâng tài khoản lên Admin.');

    await client.query('COMMIT');
    inTransaction = false;
    return promoted.rows[0];
  } catch (error) {
    if (inTransaction) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  const pool = require('../src/db');
  try {
    const result = await promoteFirstAdmin(pool, process.argv[2]);
    console.log(`Đã nâng ${result.username} thành Admin đầu tiên.`);
  } catch (error) {
    console.error(error.message || 'Không thể nâng tài khoản thành Admin.');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

if (require.main === module) main();

module.exports = { promoteFirstAdmin };
