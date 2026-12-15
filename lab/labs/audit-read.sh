# title: Who changed it? Read an audit log
# machine: ubuntu
setup() {
  local u; for u in au_mia au_leo au_sam; do id "$u" >/dev/null 2>&1 || useradd -M -s /usr/sbin/nologin "$u"; done
  rm -f /etc/audit/rules.d/50-lab.rules; mkdir -p /root/answers /etc/audit/rules.d; rm -f /root/answers/audit.txt
  python3 - "$LAB_STATE/audit-read" "$(id -u au_mia)" "$(id -u au_leo)" "$(id -u au_sam)" > /root/audit.log <<'P'
import random, sys
uids = {"au_mia": int(sys.argv[2]), "au_leo": int(sys.argv[3]), "au_sam": int(sys.argv[4])}
t, serial, ident = 1797300000.0, 100, 0
culprit = random.choice(list(uids)); tool = random.choice(["vim.basic", "nano", "tee"])
events = [("identity", "/etc/passwd"), ("identity", "/etc/shadow"), ("identity", "/etc/group"), (None, None)] * 12
events.insert(random.randint(10, 40), ("sudoers", "/etc/sudoers"))
for key, path in events:
    t += random.uniform(5, 90); serial += 1
    user = culprit if key == "sudoers" else random.choice(list(uids))
    comm = tool if key == "sudoers" else random.choice(["useradd", "passwd", "usermod", "vim.basic"])
    stamp = f"audit({t:.3f}:{serial})"
    if key is None:
        print(f"type=USER_LOGIN msg={stamp}: pid={serial} uid=0 auid={uids[user]} ses={serial % 9} msg='op=login id={uids[user]} exe=\"/usr/sbin/sshd\" hostname=10.0.0.{serial % 200} addr=10.0.0.{serial % 200} terminal=sshd res=success'")
        continue
    ident += key == "identity"
    exe = "/usr/bin/" + comm if comm != "useradd" else "/usr/sbin/useradd"
    print(f"type=SYSCALL msg={stamp}: arch=c000003e syscall=257 success=yes exit=3 a0=ffffff9c a1=55d4 a2=241 a3=1b6 items=2 ppid=1200 pid={serial + 3000} auid={uids[user]} uid=0 gid=0 euid=0 suid=0 fsuid=0 egid=0 sgid=0 fsgid=0 tty=pts1 ses=4 comm=\"{comm[:15]}\" exe=\"{exe}\" key=\"{key}\"")
    print(f"type=CWD msg={stamp}: cwd=\"/root\"")
    print(f"type=PATH msg={stamp}: item=0 name=\"/etc/\" inode=131073 dev=08:01 mode=040755 ouid=0 ogid=0 rdev=00:00 nametype=PARENT cap_fp=0 cap_fi=0 cap_fe=0 cap_fver=0 cap_frootid=0")
    print(f"type=PATH msg={stamp}: item=1 name=\"{path}\" inode={131100 + serial} dev=08:01 mode=0100640 ouid=0 ogid=0 rdev=00:00 nametype=NORMAL cap_fp=0 cap_fi=0 cap_fe=0 cap_fver=0 cap_frootid=0")
    print(f"type=PROCTITLE msg={stamp}: proctitle={(comm + ' ' + path).encode().hex().upper()}")
open(sys.argv[1], "w").write(f"{culprit}\n{tool}\n{ident}\n")
P
  echo "The raw audit log of a server is in /root/audit.log"
}
check() {
  local f=/root/answers/audit.txt s="$LAB_STATE/audit-read" r=/etc/audit/rules.d/50-lab.rules
  t "line 1: the login name of the person who changed /etc/sudoers (the auid, not root)" bash -c "[ \"\$(sed -n 1p $f | tr -d ' ')\" = \"\$(sed -n 1p $s)\" ]"
  t "line 2: the command they used (comm)" bash -c "[ \"\$(sed -n 2p $f | tr -d ' ')\" = \"\$(sed -n 2p $s)\" ]"
  t "line 3: how many events carry the key identity" bash -c "[ \"\$(sed -n 3p $f | tr -d ' ')\" = \"\$(sed -n 3p $s)\" ]"
  t "$r watches /etc/sudoers for writes and attribute changes, key sudoers" bash -c "grep -qE '^\s*-w\s+/etc/sudoers\s+-p\s+wa\s+-k\s+sudoers\s*\$' $r"
  t "and /etc/passwd the same way, key identity" bash -c "grep -qE '^\s*-w\s+/etc/passwd\s+-p\s+wa\s+-k\s+identity\s*\$' $r"
}
