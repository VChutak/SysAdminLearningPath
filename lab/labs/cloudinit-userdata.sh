# title: Write cloud-init user-data and meta-data
# machine: ubuntu
setup() {
  rm -rf /root/cloud; mkdir -p /root/cloud
  ssh-keygen -q -t ed25519 -N '' -C ops@laptop -f /root/cloud/id_ed25519
  echo "The public key to inject is /root/cloud/id_ed25519.pub. Write /root/cloud/user-data and /root/cloud/meta-data."
}
check() {
  local u=/root/cloud/user-data m=/root/cloud/meta-data
  # shellcheck disable=SC2329  # called through t below
  py() { python3 -c "import yaml,sys; u=yaml.safe_load(open('$u')); m=yaml.safe_load(open('$m')); key=open('/root/cloud/id_ed25519.pub').read().strip(); ops=[x for x in u.get('users',[]) if isinstance(x,dict) and x.get('name')=='ops']; sys.exit(0 if ($1) else 1)"; }
  t "user-data starts with the #cloud-config line" bash -c "head -1 $u | grep -qx '#cloud-config'"
  t "cloud-init's own schema check accepts it" cloud-init schema -c "$u"
  t "it creates the user ops with the public key" py "ops and key in ops[0].get('ssh_authorized_keys',[])"
  t "ops gets passwordless sudo and bash" py "ops and 'NOPASSWD' in str(ops[0].get('sudo')) and ops[0].get('shell')=='/bin/bash'"
  t "it installs nginx" py "'nginx' in (u.get('packages') or [])"
  t "it writes /etc/motd" py "any(f.get('path')=='/etc/motd' for f in (u.get('write_files') or []))"
  t "it runs a command at first boot (runcmd)" py "bool(u.get('runcmd'))"
  t "meta-data sets instance-id and local-hostname web-01" py "m.get('instance-id') and m.get('local-hostname')=='web-01'"
}
