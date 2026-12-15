# title: A RAM-backed scratch area with safe options
# machine: ubuntu
setup() { lab_fstab_clean ' /scratch '; umount -l /scratch 2>/dev/null; mkdir -p /scratch; }
check() {
  t "/scratch is a tmpfs" bash -c "[ \"\$(findmnt -nvo FSTYPE /scratch)\" = tmpfs ]"
  t "it is limited to 64M" bash -c "findmnt -nvo OPTIONS /scratch | grep -q 'size=65536k'"
  t "programs cannot run from it (noexec) and setuid is ignored (nosuid)" bash -c "o=\$(findmnt -nvo OPTIONS /scratch); [[ \$o == *noexec* && \$o == *nosuid* ]]"
  t "/etc/fstab mounts it at boot" bash -c "grep -qE '^tmpfs[[:space:]]+/scratch[[:space:]]+tmpfs' /etc/fstab"
}
