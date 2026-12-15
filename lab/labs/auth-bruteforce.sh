# title: Read a brute-force attack in the auth log
# machine: ubuntu
setup() {
  mkdir -p /root/answers; rm -f /root/answers/attack.txt
  python3 - <<'P' > /tmp/auth-lines
import random
attacker = f"{random.randint(30,220)}.{random.randint(0,255)}.{random.randint(0,255)}.{random.randint(1,254)}"
victim = random.choice(["backup", "jenkins", "deploy", "monitor"])
fails = random.randint(40, 90)
noise = [f"{random.randint(30,220)}.{random.randint(0,255)}.0.{random.randint(1,254)}" for _ in range(6)]
lines = []
for _ in range(fails):
    lines.append(f"Failed password for {random.choice(['root','admin',victim,'test'])} from {attacker} port {random.randint(30000,60000)} ssh2")
for ip in noise:
    for _ in range(random.randint(1, 8)):
        lines.append(f"Failed password for root from {ip} port {random.randint(30000,60000)} ssh2")
random.shuffle(lines)
lines.append(f"Accepted password for {victim} from {attacker} port 51515 ssh2")
lines.append("Accepted publickey for student from 10.0.0.2 port 40000 ssh2")
print(f"#ANSWER {attacker} {victim} {fails}")
print("\n".join(lines))
P
  head -n1 /tmp/auth-lines | cut -d' ' -f2- > "$LAB_STATE/auth.answer"
  tail -n +2 /tmp/auth-lines | while IFS= read -r l; do logger -t sshd -p auth.info -- "$l"; done
  rm -f /tmp/auth-lines
}
check() {
  local ip user n; read -r ip user n < "$LAB_STATE/auth.answer"
  local f=/root/answers/attack.txt
  t "ip= the address with the most failed logins" bash -c "grep -qx 'ip=$ip' $f"
  t "failures= how many failed logins came from it" bash -c "grep -qx 'failures=$n' $f"
  t "user= the account that address then logged in to successfully" bash -c "grep -qx 'user=$user' $f"
}
