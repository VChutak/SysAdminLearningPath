# title: Server boots into emergency mode
# machine: ubuntu
# needs: vm
# hint: The console says "You are in emergency mode". Read journalctl -xb and look for the mount or device that timed out.
# hint: The bad unit points at /etc/fstab. Compare its lines with lsblk -f: which UUID does not exist?
# hint: Comment out or fix the line (add nofail for disks that may be absent), run systemctl daemon-reload and mount -a, then reboot.
do_break() {
  mkdir -p /mnt/archive
  echo 'UUID=0badf00d-dead-beef-0000-000000000000 /mnt/archive xfs defaults 0 0' >> /etc/fstab
  systemctl daemon-reload
  echo 'root:labroot' | chpasswd
  echo "Now reboot the VM (sudo reboot). It stops in emergency mode: open its console in the VirtualBox window and log in as root, password labroot."
}
verify() {
  t "findmnt --verify finds no fstab errors" findmnt --verify
  t "the system booted fully (not degraded to emergency)" bash -c "[ \"\$(systemctl is-system-running)\" != maintenance ]"
  t "every fstab mount is mounted or marked nofail" bash -c "mount -a"
}
