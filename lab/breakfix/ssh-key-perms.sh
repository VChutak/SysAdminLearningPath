# title: Key login stopped working for one user
# machine: rhel
# hint: The key is fine. Watch the server while the login fails: journalctl -u sshd -f (or -u ssh on Ubuntu), then try ssh -i /root/.ssh/deploy_key deploy@localhost in another shell.
# hint: sshd refuses keys when the home directory, ~/.ssh or authorized_keys can be written by other users (StrictModes). ls -ld /home/deploy /home/deploy/.ssh.
# hint: Home 755 or 700, ~/.ssh 700, authorized_keys 600, all owned by deploy. Turning StrictModes off is not a fix.
# hint: Fixed, but the login is still cut off with "Connection closed"? This VM runs OpenSSH 9.9, which penalises addresses with repeated failed logins, localhost included: the journal shows "drop connection ... penalty: failed authentication". Wait a minute or two and try again; do not turn PerSourcePenalties off.
do_break() {
  id deploy >/dev/null 2>&1 || useradd -m -s /bin/bash deploy
  mkdir -p /root/.ssh /home/deploy/.ssh
  [ -f /root/.ssh/deploy_key ] || ssh-keygen -q -t ed25519 -N '' -f /root/.ssh/deploy_key
  cp /root/.ssh/deploy_key.pub /home/deploy/.ssh/authorized_keys
  chown -R deploy:deploy /home/deploy
  chmod -R 777 /home/deploy
  if systemctl list-unit-files ssh.socket >/dev/null 2>&1; then systemctl enable --now ssh.socket; else systemctl enable --now sshd; fi
  echo "To test the login: ssh -i /root/.ssh/deploy_key deploy@localhost"
  echo "(OpenSSH 9.8+ briefly blocks an address after repeated failed logins, so space out your attempts.)"
}
verify() {
  t "deploy can log in with the key" timeout 15 ssh -i /root/.ssh/deploy_key -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null deploy@localhost true
  t "/home/deploy is not writable by group or others" bash -c '[ $(( 0$(stat -c %a /home/deploy) & 022 )) -eq 0 ]'
  t "/home/deploy/.ssh is 700" bash -c '[ "$(stat -c %a /home/deploy/.ssh)" = 700 ]'
  t "authorized_keys is 600 and owned by deploy" bash -c '[ "$(stat -c %a:%U /home/deploy/.ssh/authorized_keys)" = 600:deploy ]'
  t "StrictModes is still on" bash -c 'sshd -T 2>/dev/null | grep -qi "^strictmodes yes"'
}
