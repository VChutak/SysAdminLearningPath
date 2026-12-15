# title: Add a kernel parameter and boot menu timeout
# machine: ubuntu
# needs: vm
setup() {
  if is_distro rhel; then grubby --update-kernel=ALL --remove-args=audit_backlog_limit >/dev/null
  else sed -i 's/ *audit_backlog_limit=[0-9]*//' /etc/default/grub; sed -i 's/^GRUB_TIMEOUT=.*/GRUB_TIMEOUT=0/' /etc/default/grub; update-grub >/dev/null 2>&1; fi
}
check() {
  if is_distro rhel; then
    t "every kernel entry has audit_backlog_limit=8192" bash -c "! grubby --info=ALL | grep '^args=' | grep -v audit_backlog_limit=8192"
    t "new kernels get it too (/etc/default/grub)" bash -c "grep -q 'audit_backlog_limit=8192' /etc/default/grub"
  else
    t "/etc/default/grub adds audit_backlog_limit=8192 to GRUB_CMDLINE_LINUX" bash -c "grep -E '^GRUB_CMDLINE_LINUX(_DEFAULT)?=' /etc/default/grub | grep -q audit_backlog_limit=8192"
    t "the generated grub.cfg has it on the kernel lines (config regenerated)" bash -c "grep -E '^\s*linux\s' /boot/grub/grub.cfg | grep -q audit_backlog_limit=8192"
  fi
  t "the boot menu waits 5 seconds (GRUB_TIMEOUT=5)" bash -c "grep -qx 'GRUB_TIMEOUT=5' /etc/default/grub"
}
