# title: A playbook with a template, a handler and a vault
# machine: ubuntu
setup() {
  rm -rf /root/ansible /etc/myapp; mkdir -p /root/ansible
  echo labvault > /root/ansible/.vault_pass; chmod 600 /root/ansible/.vault_pass
  printf '[Unit]\nDescription=My app\n\n[Service]\nExecStart=/bin/sleep infinity\n' > /usr/lib/systemd/system/myapp.service
  systemctl daemon-reload; systemctl disable -q --now myapp 2>/dev/null; true
  echo "Work in /root/ansible. The vault password is in /root/ansible/.vault_pass; the database password is S3cr3t-lab."
}
check() {
  local d=/root/ansible f=/etc/myapp/app.conf
  # shellcheck disable=SC2329  # passed to t through declare -f
  pb() { cd /root/ansible && ansible-playbook -i inventory site.yml --vault-password-file .vault_pass "$@"; }
  t "group_vars/all/vault.yml is encrypted with ansible-vault" bash -c "head -1 $d/group_vars/all/vault.yml | grep -q '^\\\$ANSIBLE_VAULT'"
  t "the playbook runs against localhost (inventory, site.yml)" bash -c "$(declare -f pb); pb >/tmp/lab-ans1 2>&1"
  t "$f has port=8080 and the vaulted db_password" bash -c "grep -qx 'port=8080' $f && grep -qx 'db_password=S3cr3t-lab' $f"
  t "$f is mode 640" bash -c "[ \"\$(stat -c %a $f)\" = 640 ]"
  t "myapp is running and enabled" bash -c "systemctl is-active -q myapp && systemctl is-enabled -q myapp"
  t "a second run changes nothing (changed=0): idempotent" bash -c "$(declare -f pb); pb 2>&1 | grep -E '^localhost' | grep -q 'changed=0 .*failed=0'"
  t "when the file is edited by hand, a run puts it back and the handler restarts myapp" bash -c "$(declare -f pb); p=\$(systemctl show -P MainPID myapp); echo junk >> $f; pb >/dev/null 2>&1 && ! grep -q junk $f && [ \"\$(systemctl show -P MainPID myapp)\" != \$p ]"
  t "and when nothing changed, the handler does not restart it" bash -c "$(declare -f pb); p=\$(systemctl show -P MainPID myapp); pb >/dev/null 2>&1; [ \"\$(systemctl show -P MainPID myapp)\" = \$p ]"
}
