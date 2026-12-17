import { createMemoryApp } from '../src/node/bootstrap.js';

const NOW = new Date('2026-12-17T12:00:00Z');
const app = await createMemoryApp({ now: NOW });

async function chat(title: string, turns: string[]) {
  console.log(`\n================ ${title}`);
  let sid: string | undefined;
  for (const t of turns) {
    const r = await app.agent.handle(sid, t);
    sid = r.sessionId;
    console.log(`\n> ${t}\n[${r.route}${r.trace.cache ? ' cache=' + r.trace.cache : ''}] ${r.reply}`);
    if (r.suggestions.length) console.log(`   (chips: ${r.suggestions.join(' | ')})`);
  }
}

const which = process.argv[2];
const S: Record<string, [string, string[]]> = {
  dmg: ['damaged within 72h', ['My pair arrived damaged, the sole is coming off', 'KRB-10001, aarav.mehta@example.com', 'accept']],
  custom: ['custom damaged: newer policy', ['my custom pair arrived damaged and I want a refund. order KRB-10002 email diya.nair@example.com', 'ok refund then', 'accept']],
  multi: ['multi issue', ['The grey runners are the wrong colour and the custom pair is damaged. KRB-10003 rohan.kulkarni@example.com', '1', '1']],
  size: ['size exchange', ['these are too tight, can I exchange for a 8? KRB-10004 isha.kapoor@example.com', 'yes', 'accept']],
  sale: ['sale conflict', ['I changed my mind about both pairs, they are unworn. KRB-10005 kabir.shah@example.com']],
  late: ['missing', ['my parcel never arrived KRB-10006 meera.iyer@example.com', 'accept']],
  cancel: ['cancel', ['cancel my order KRB-10007 arjun.verma@example.com', 'accept']],
  cancel2: ['cancel closed', ['cancel my order KRB-10008 sara.khan@example.com']],
  now: ['cancel NOW', ['cancel my order KRB-10009 vikram.rao@example.com']],
  box: ['box', ['I want to cancel my order KRB-10010 neha.joshi@example.com', 'accept']],
  faq: ['faq', ['How long does a refund take?', 'what is the support opening hours?', 'when will you dispatch my order?', 'does Kerb Now reach 411045?', 'show me running shoes under ₹10,000']],
};
for (const [k, [title, turns]] of Object.entries(S)) if (!which || which === k) await chat(title, turns);
