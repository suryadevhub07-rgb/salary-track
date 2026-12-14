const bcrypt = require('bcryptjs');
const User = require('../models/User');

async function bootstrapAdmin() {
  if (process.env.SUPER_ADMIN_BOOTSTRAP_ENABLED !== '1') return;

  const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SUPER_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error('SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD are required when admin bootstrap is enabled.');
  }
  if (password.length < 12 || password.length > 72) {
    throw new Error('SUPER_ADMIN_PASSWORD must contain 12 to 72 characters.');
  }

  let admin = await User.findOne({ email }).select('+passwordHash');
  if (!admin) {
    const baseUsername = email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 24) || 'super_admin';
    let username = baseUsername;
    let suffix = 1;
    while (await User.exists({ username })) {
      const suffixText = `_${suffix}`;
      username = `${baseUsername.slice(0, 24 - suffixText.length)}${suffixText}`;
      suffix += 1;
    }
    const passwordHash = await bcrypt.hash(password, 12);
    admin = await User.create({ username, email, passwordHash, role: 'SUPER_ADMIN', isBlocked: false });
  } else if (admin.role !== 'SUPER_ADMIN') {
    throw new Error('SUPER_ADMIN_EMAIL belongs to an existing non-admin account. Refuse to escalate without manual review.');
  }
}

module.exports = bootstrapAdmin;
