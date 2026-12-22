#!/usr/bin/env python3
"""win-hunt.py: hunt Windows persistence and rare activity in the S05 SIEM lab's recordings.

Reads ../siem/data/events.ndjson (run ../siem/get-data.sh first; the SIEM itself
does not need to be running).

  ./win-hunt.py persist             scheduled tasks, services, WMI subscriptions and
                                    autostart registry values that were created
  ./win-hunt.py stack pair          parent -> child process pairs, rarest first
  ./win-hunt.py stack image         programs that ran (Sysmon 1), rarest first
  ./win-hunt.py stack task|service  names of created tasks or services, rarest first
  options: --top N (rows, default 15), --host NAME (one host only)
"""
import argparse
import collections
import html
import json
import re
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'siem' / 'data' / 'events.ndjson'

# registry keys that make Windows start a program at boot or logon
AUTOSTART = re.compile(
    r'\\CurrentVersion\\Run(Once)?(Ex)?\\|\\Winlogon\\(Shell|Userinit)$|\\Image File Execution Options\\[^\\]+\\Debugger$'
    r'|\\Environment\\UserInitMprLogonScript$|\\Services\\[^\\]+\\ImagePath$', re.I)


def events(host=None):
    if not DATA.exists():
        sys.exit(f'{DATA} not found: run ../siem/get-data.sh first')
    with DATA.open() as f:
        for line in f:
            e = json.loads(line)
            if host and e.get('host.name', '').lower() != host.lower():
                continue
            yield e


def clean(v, n=110):
    v = html.unescape(str(v or '')).strip().replace('\\"', '"').replace('\\\\', '\\')
    v = re.sub(r'^"(.*)"$', r'\1', v)  # Sysmon wraps WMI values in one pair of quotes
    v = re.sub(r'\s+', ' ', v)
    return v if len(v) <= n else v[: n - 3] + '...'


def ts(e):
    return str(e.get('@timestamp', ''))[:19].replace('T', ' ')


# Event IDs are unique only within one provider: Kernel-Boot also logs an event 20 and
# Terminal Services an event 21, so match the channel as well as the number.
CHANNEL = {'4698': 'Security', '7045': 'System', '1': 'Sysmon', '13': 'Sysmon', '19': 'Sysmon', '20': 'Sysmon', '21': 'Sysmon'}


def channel_id(e):
    eid = str(e.get('EventID'))
    return eid if CHANNEL.get(eid, '?') in str(e.get('Channel', '')) else ''


def task_command(xml):
    xml = html.unescape(xml or '')
    cmd = re.search(r'<Command>(.*?)</Command>', xml, re.S)
    args = re.search(r'<Arguments>(.*?)</Arguments>', xml, re.S)
    return ' '.join(x.group(1).strip() for x in (cmd, args) if x)


def persist(host):
    rows = collections.defaultdict(list)
    for e in events(host):
        eid, h = channel_id(e), e.get('host.name', '?')
        if eid == '4698':
            rows['Scheduled tasks created (Security 4698)'].append(
                (ts(e), h, e.get('SubjectUserName', ''), e.get('TaskName', ''), clean(task_command(e.get('TaskContent')))))
        elif eid == '7045':
            rows['Services installed (System 7045)'].append(
                (ts(e), h, e.get('AccountName', ''), e.get('ServiceName', ''), clean(e.get('ImagePath'))))
        elif eid in ('19', '20', '21'):
            what = {'19': 'filter  ' + clean(e.get('Query'), 90), '20': 'consumer ' + clean(e.get('Destination'), 90),
                    '21': 'binding ' + clean(e.get('Consumer'), 45) + ' -> ' + clean(e.get('Filter'), 45)}[eid]
            if e.get('Operation', 'Created') != 'Created':
                what = f"{what.split()[0]} {e.get('Operation', '').lower()}"
            rows['WMI event subscriptions (Sysmon 19 filter, 20 consumer, 21 binding)'].append(
                (ts(e), h, e.get('User', '').split('\\')[-1], clean(e.get('Name'), 30) if eid != '21' else '', what))
        elif eid == '13' and AUTOSTART.search(e.get('TargetObject', '')):
            key = e.get('TargetObject', '')
            if '\\Services\\' in key and not re.search(r'cmd|powershell|comspec|\\temp\\|\\users\\', str(e.get('Details', '')), re.I):
                continue  # ordinary service registrations: thousands of them, see 7045 for new services
            rows['Autostart registry values written (Sysmon 13)'].append(
                (ts(e), h, e.get('Image', '').split('\\')[-1], clean(key.split('\\')[-1], 30), clean(e.get('Details'), 80)))
    if not rows:
        print('(nothing found)')
    for title, items in rows.items():
        print(f'== {title}')
        for r in sorted(items):
            print('  ' + '  '.join(f'{c:<{w}}' for c, w in zip(r, (19, 13, 10, 18, 0))).rstrip())
        print()


def stack(field, host, top):
    get = {
        'pair': lambda e: channel_id(e) == '1' and
        f"{e.get('ParentImage', '?').split(chr(92))[-1].lower()} -> {e.get('Image', '?').split(chr(92))[-1].lower()}",
        'image': lambda e: channel_id(e) == '1' and e.get('Image', '').lower(),
        'task': lambda e: channel_id(e) == '4698' and e.get('TaskName'),
        'service': lambda e: channel_id(e) == '7045' and e.get('ServiceName'),
    }[field]
    count, hosts = collections.Counter(), collections.defaultdict(set)
    for e in events(host):
        v = get(e)
        if v:
            count[v] += 1
            hosts[v].add(e.get('host.name', '?'))
    print(f'{len(count)} distinct values, {sum(count.values())} events. Rarest first:')
    print(f'  {"count":>5}  {"hosts":>5}  value')
    for v, n in sorted(count.items(), key=lambda x: (x[1], x[0]))[:top]:
        print(f'  {n:>5}  {len(hosts[v]):>5}  {v}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('mode', choices=['persist', 'stack'])
    ap.add_argument('field', nargs='?', default='pair', choices=['pair', 'image', 'task', 'service'])
    ap.add_argument('--top', type=int, default=15)
    ap.add_argument('--host')
    a = ap.parse_args()
    persist(a.host) if a.mode == 'persist' else stack(a.field, a.host, a.top)
