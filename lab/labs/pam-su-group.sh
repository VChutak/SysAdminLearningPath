# title: Only one group may use su
# machine: ubuntu
setup() {
  getent group suadmins >/dev/null || groupadd suadmins
  id suop >/dev/null 2>&1 || useradd -m -s /bin/bash suop
  gpasswd -d suop suadmins >/dev/null 2>&1; gpasswd -d student suadmins >/dev/null 2>&1
  sed -i -E 's/^(\s*auth\s+\S+\s+pam_wheel\.so.*)$/# \1/' /etc/pam.d/su
  echo 'root:labroot' | chpasswd
  echo "root's password here is labroot."
}
check() {
  # su_as USER: run su as USER, typing root's password; exit 0 if it got a root shell
  cat > "$LAB_STATE/su-try.py" <<'P'
import os, pty, sys, time, select
pid, fd = pty.fork()
if pid == 0:
    os.execvp("runuser", ["runuser", "-u", sys.argv[1], "--", "su", "-", "root", "-c", "id -u"])
out, sent, end = b"", False, time.time() + 6
while time.time() < end:
    r, _, _ = select.select([fd], [], [], 0.2)
    if r:
        try: data = os.read(fd, 1024)
        except OSError: break
        if not data: break
        out += data
        if not sent and b"assword" in out: os.write(fd, b"labroot\n"); sent = True
sys.exit(0 if out.strip().endswith(b"0") else 1)
P
  t "suop is in the group suadmins" bash -c "id -nG suop | grep -qw suadmins"
  t "the rule is in /etc/pam.d/su (pam_wheel.so with group=suadmins)" bash -c "grep -qE '^\s*auth\s+(required|requisite)\s+pam_wheel\.so.*group=suadmins' /etc/pam.d/su"
  t "suop can su to root with root's password" python3 "$LAB_STATE/su-try.py" suop
  t "student cannot, even with root's password" bash -c "! python3 $LAB_STATE/su-try.py student"
}
