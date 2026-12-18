// Makes a support agent: someone who can open the support desk (#/desk) and answer tickets.
//   npm run add-agent -- you@example.com "Your Name"
//   npm run add-agent -- you@example.com "New Name" --rename     (only changes the name of an existing agent; the password stays)
// Self-signup can never make an agent, so this is the only way in. It always sets a NEW password, even for an email that already has an
// account, so nobody who registered that address first can sign in as staff. The password is asked for with nothing shown on screen
// (or taken from AGENT_PASSWORD, for scripts).
import { loadDotEnv } from '../src/node/env.js';
import { readConfig } from '../src/config.js';
import { hashPassword } from '../src/auth/password.js';
import { Rest, SupabaseStore } from '../src/store/supabase.js';
import type { User } from '../src/types.js';

loadDotEnv();
const cfg = readConfig(process.env);
const args = process.argv.slice(2);
const renameOnly = args.includes('--rename');
const [email, ...nameParts] = args.filter((a) => a !== '--rename');
const name = nameParts.join(' ').trim() || 'Support';
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { console.error('Usage: npm run add-agent -- you@example.com "Your Name"'); process.exit(1); }
if (!cfg.supabase) { console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env first. (The local demo server keeps everything in memory, so an agent made here would not exist there.)'); process.exit(1); }

function askHidden(q: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(q);
    const stdin = process.stdin;
    if (!stdin.isTTY) { let buf = ''; stdin.on('data', (d) => { buf += d; }); stdin.on('end', () => resolve(buf.trim())); return; }
    let pw = '';
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
    const onData = (ch: string) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n') { stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); process.stdout.write('\n'); resolve(pw); return; }
        if (c === '\u0003') process.exit(130);
        if (c === '\u007f') pw = pw.slice(0, -1); else pw += c;
      }
    };
    stdin.on('data', onData);
  });
}

if (renameOnly) {
  const store = new SupabaseStore(new Rest(cfg.supabase));
  const existing = await store.getUserByEmail(email);
  if (!existing || existing.role !== 'agent') { console.error('No support agent with that email. Create one without --rename.'); process.exit(1); }
  await store.updateUser({ ...existing, name });
  console.log(`${email} is now called "${name}". Sign out and in again to see it.`);
  process.exit(0);
}

const password = process.env.AGENT_PASSWORD || await askHidden('New password for this agent (at least 10 characters, nothing is shown): ');
if (password.length < 10) { console.error('Use at least 10 characters.'); process.exit(1); }

const store = new SupabaseStore(new Rest(cfg.supabase));
const existing = await store.getUserByEmail(email);
const pw = await hashPassword(password);
if (existing) {
  await store.updateUser({ ...existing, name: existing.name || name, role: 'agent', pw });
  console.log(`${email} is now a support agent (the account already existed, its password was replaced).`);
} else {
  const user: User = { id: crypto.randomUUID(), email: email.toLowerCase(), name, phone: '0000000000', createdAt: new Date().toISOString(), pw, role: 'agent' };
  if (!(await store.createUser(user))) { console.error('Could not create the account.'); process.exit(1); }
  console.log(`Created the support agent ${email}.`);
}
console.log('Sign in on the site with that email, then open "Support desk" in the header.');
