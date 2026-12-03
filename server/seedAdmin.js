require('dotenv').config();
const bcrypt = require('bcryptjs');
const connectDB = require('./db');
const { User } = require('./models');

async function run() {
  await connectDB();
  const name = process.env.ADMIN_NAME || 'CommunityHub Administrator';
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || password.length < 8) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 8 characters) in .env first.');
  const existing = await User.findOne({ email });
  if (existing) {
    existing.role = 'admin';
    existing.name = name;
    await existing.save();
    console.log(`Existing account ${email} was given admin access.`);
  } else {
    const passwordHash = await bcrypt.hash(password, 12);
    await User.create({ name, email, passwordHash, role: 'admin' });
    console.log(`Initial admin account created for ${email}.`);
  }
  await require('mongoose').disconnect();
}

run().catch(async (error) => {
  console.error(error.message);
  await require('mongoose').disconnect().catch(() => {});
  process.exit(1);
});
