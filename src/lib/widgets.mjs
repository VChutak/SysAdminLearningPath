// Interactive widgets (```explore blocks) found in the notes, for the
// Interactive tools page. Each entry links to the section that holds it.
import GithubSlugger from 'github-slugger';
import { TRACKS } from './vault.mjs';

const LABELS = {
  chmod: 'chmod calculator',
  umask: 'umask explorer',
  cron: 'Cron and systemd timer explorer',
  cidr: 'Subnet calculator',
  find: 'find tester',
  regex: 'Regex tester',
  script: 'sed and awk playground',
  expand: 'Shell expansion stepper',
  redirect: 'Redirection visualizer',
  systemd: 'systemd dependency explorer',
  route: 'Routing decision explorer',
  lvm: 'LVM lab',
  promql: 'PromQL rate() explorer',
  k8sres: 'Requests, limits and QoS',
  slo: 'Error budget calculator',
  winevent: 'Windows event reader',
  mailhdr: 'Email header reader',
  authlog: 'Linux auth log reader',
  detect: 'Detection rule tester',
  cvss: 'CVSS 4.0 and EPSS prioritiser',
  timeline: 'Incident timeline builder',
  vlantrace: 'VLAN frame tracer',
  acl: 'ACL evaluator',
  fwrules: 'Firewall rule-order tester',
  ospf: 'OSPF path chooser',
  wifiplan: 'Wi-Fi coverage and channel planner',
};

/** Heading text as Astro renders it (inline markdown stripped), for the anchor id. */
function plain(text) {
  return text
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_]/g, '')
    .trim();
}

const DESC = {
  chmod: 'Click permission bits or type a mode like 750 or u+x, and see the octal, the ls -l string and what each bit allows.',
  umask: 'Pick a umask and see the permissions new files and directories get, bit by bit.',
  cron: 'Type a crontab schedule or a systemd OnCalendar= value: read it in plain English, see the next runs, and get the same schedule as a timer unit or a crontab line.',
  cidr: 'Type an IPv4 or IPv6 address with a prefix: network, range and host count for IPv4; compressed and expanded form, /64 count, address type and EUI-64 for IPv6.',
  find: 'Fill in -name, -size, -mtime, -perm and other tests, and watch which files in a sample tree match.',
  regex: 'Type a pattern and watch matches light up in a log, switch between grep, grep -E and grep -P, and read what each token means.',
  script: 'Edit sed and awk programs against a sample access log; the output updates as you type. Checked against GNU sed and gawk.',
  expand: 'Type a command line and see each expansion step bash takes: braces, ~, variables, word splitting, globbing, quote removal.',
  redirect: 'Type a command with > 2>&1 | and see where stdout and stderr end up, step by step, with the ordering traps flagged.',
  systemd: 'Tick Wants=, Requires=, After= and enable, then boot or start the unit and see what starts, in which order, and what fails.',
  route: 'Pick a destination and see which route the kernel chooses: longest prefix first, then the lowest metric, as ip route get shows it.',
  lvm: 'Run pvcreate, vgcreate, lvcreate, lvextend and friends on three virtual disks and watch extents and filesystems change.',
  promql: 'Slide through a counter and see exactly how rate(), increase() and irate() are computed, resets and extrapolation included.',
  k8sres: 'Set CPU and memory requests and limits and see the QoS class, scheduling, throttling, OOMKilled and what the HPA decides.',
  slo: 'Pick an SLO and an error rate and see the error budget, allowed downtime, burn rate and which burn-rate alerts would fire.',
  winevent: 'Paste a Windows event (XML or Event Viewer text) and read every field in plain English: logon types, failure codes, Kerberos ciphers, group SIDs, decoded -enc commands, and what to flag.',
  mailhdr: 'Paste email headers and read the delivery path, SPF, DKIM and DMARC results (and for which domain they passed), lookalike domains, mismatched Reply-To and pressure words.',
  authlog: 'Paste lines from auth.log, secure or journalctl and read each in plain English, with failed logins per source, guessing followed by a success, sudo denials and new admin accounts flagged.',
  detect: 'Edit a Sigma-style rule and watch it run against labelled process events: alerts, false positives and misses update as you type.',
  cvss: 'Build a CVSS 4.0 vector with FIRST\'s scoring, add EPSS, KEV, exposure and asset value, and see the tier and deadline, and why a critical score is not always first.',
  wifiplan: 'Drag access points around an office floor plan with walls: signal heatmap on 2.4, 5 and 6 GHz, coverage against the -67 dBm target, channel conflicts and width up to 320 MHz, DFS, and estimated speed for Wi-Fi 5, 6, 6E and 7 clients, including MLO.',
  ospf: 'Five routers, link bandwidths and costs: watch SPF settle each router step by step, see the chosen path and route, equal-cost paths, link failures and the reference bandwidth trap.',
  fwrules: 'Edit and reorder one rule list and see it as nftables, MikroTik and pfSense config, with a test matrix of packets, shadowed rules, default policies and how each platform handles replies.',
  acl: 'Paste a Cisco IOS ACL and describe a packet: see which line decides and why each line above it did not, the implicit deny, shadowed rules, and wildcard masks bit by bit.',
  vlantrace: 'Follow one frame through access ports, a trunk and a router on a stick, with its 802.1Q tag on every link; break the allowed list or the native VLAN and see where it goes wrong.',
  timeline: 'Paste lines from web, syslog, firewall, cloud and Windows logs in different time zones, and see them in one UTC order with gaps and an indicator highlighted.',
  text: 'Run the command on sample data, toggle its options and see the output change as you type.',
};
const TEXT_DESC = {
  sort: 'Sort sample lines by field, numerically or in reverse, and see why -n and -k change the order.',
  cut: 'Pick a delimiter and fields from sample lines and see exactly which columns come out.',
  grep: 'Type a pattern, toggle -i, -v, -c and other flags, and see which sample lines match.',
  uniq: 'See why uniq only removes neighbouring duplicates, and how -c, -d and sort change that.',
};
const ICON = { chmod: 'lock', umask: 'lock', cron: 'sync', cidr: 'map', find: 'search', text: 'terminal', regex: 'search', script: 'terminal', expand: 'terminal', redirect: 'send', systemd: 'play', route: 'map', lvm: 'download', promql: 'progress', k8sres: 'dashboard', slo: 'progress', winevent: 'search', mailhdr: 'send', authlog: 'lock', detect: 'focus', cvss: 'fire', timeline: 'calendar', vlantrace: 'map', acl: 'lock', fwrules: 'lock', ospf: 'map', wifiplan: 'map' };

let cache = null;
export function widgetList(site) {
  if (cache && cache.stamp === site.stamp) return cache.list;
  const list = [];
  for (const n of site.notes) {
    if (!n.body || !n.body.includes('```explore')) continue;
    const slugger = new GithubSlugger();
    let anchor = '';
    let fence = false;
    for (const line of n.body.split('\n')) {
      const t = line.replace(/^(\s*>\s?)+/, '');
      const ex = t.match(/^```explore\s+(\w+)(.*)$/);
      if (ex) {
        const [name, args] = [ex[1], ex[2].trim().split(/\s+/).filter(Boolean)];
        const label = name === 'text' ? `${args[0] || 'text'} playground` : name === 'promql' && args[0] === 'histogram' ? 'histogram_quantile() explorer' : LABELS[name] || `${name} explorer`;
        list.push({ name, label, desc: (name === 'text' && TEXT_DESC[args[0]]) || (name === 'promql' && args[0] === 'histogram' ? 'Change the bucket counts and the quantile and see how histogram_quantile() interpolates, and why its answer is only an estimate.' : '') || DESC[name] || '', icon: ICON[name] || 'focus', note: n.title, spine: site.spineOf ? site.spineOf(n.title) : '', url: n.url + (anchor ? '#' + anchor : '') });
        fence = true;
        continue;
      }
      if (/^(```|~~~)/.test(t)) { fence = !fence; continue; }
      if (fence) continue;
      const h = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (h) {
        const id = slugger.slug(plain(h[2]));
        if (h[1].length >= 2) anchor = id;
      }
    }
  }
  // grouped by track (in the site's track order, Linux first), then by spine in
  // reading order (an `order:` in the spine's frontmatter wins over its number)
  const byTitle = new Map(site.notes.map((n) => [n.title, n]));
  for (const w of list) {
    const ti = TRACKS.findIndex((t) => t.spineRe.test(w.spine || ''));
    w.track = ti >= 0 ? TRACKS[ti].id : '';
    w.trackName = ti >= 0 ? TRACKS[ti].name : 'Other';
    w.trackRank = ti >= 0 ? ti : TRACKS.length;
    const sp = byTitle.get(w.spine);
    w.spineRank = sp?.order ?? (parseInt((w.spine || '').replace(/^[A-Z]/, ''), 10) || 99);
  }
  list.sort((a, b) => a.trackRank - b.trackRank || a.spineRank - b.spineRank || (a.spine || '').localeCompare(b.spine || '') || a.label.localeCompare(b.label));
  cache = { stamp: site.stamp, list };
  return list;
}
