# title: Key-based login for a deploy user
# machine: ubuntu
setup() {
  id deploy >/dev/null 2>&1 || useradd -m -s /bin/bash deploy
  rm -rf /home/deploy/.ssh /home/student/.ssh; passwd -l deploy >/dev/null
  systemctl enable -q --now ssh.socket 2>/dev/null || systemctl enable -q --now ssh
}
check() {
  t "student has an Ed25519 key pair" test -s /home/student/.ssh/id_ed25519.pub
  t "deploy's .ssh is 700 and authorized_keys is 600, both owned by deploy" bash -c "[ \$(stat -c %a:%U /home/deploy/.ssh) = 700:deploy ] && [ \$(stat -c %a:%U /home/deploy/.ssh/authorized_keys) = 600:deploy ]"
  t "student can ssh deploy@localhost with the key, no password" runuser -u student -- ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new deploy@localhost true
}
