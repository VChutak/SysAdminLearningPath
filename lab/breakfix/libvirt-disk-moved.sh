# title: The VM will not start after the storage move
# machine: ubuntu
# hint: Start it and read the error: virsh start app01. Which file does it complain about?
# hint: Where does the VM think its disk is (virsh domblklist app01), and where is it now? ls /srv/vms. The images moved to the new disk, the VM definitions did not.
# hint: Point the disk at its new path with virsh edit app01 (the <source file=.../> line), or virt-xml app01 --edit --disk path=/srv/vms/app01.qcow2. Then start it, and make sure it comes back at boot.
do_break() {
  systemctl enable -q --now libvirtd
  virsh destroy app01 >/dev/null 2>&1; virsh undefine app01 --remove-all-storage >/dev/null 2>&1
  rm -rf /srv/vms; rm -f /var/lib/libvirt/images/app01.qcow2; mkdir -p /srv/vms
  qemu-img create -q -f qcow2 /var/lib/libvirt/images/app01.qcow2 2G
  virt-install -q --name app01 --memory 128 --vcpus 1 --import --osinfo generic \
    --disk /var/lib/libvirt/images/app01.qcow2,bus=virtio --network none --graphics none \
    --virt-type qemu --noautoconsole >/dev/null 2>&1
  virsh autostart app01 >/dev/null
  # the storage team moved the images to the new volume over the weekend
  virsh destroy app01 >/dev/null 2>&1
  mv /var/lib/libvirt/images/app01.qcow2 /srv/vms/app01.qcow2
}
verify() {
  t "app01 is running" bash -c "[ \"\$(virsh domstate app01)\" = running ]"
  t "it uses the disk at its new place, /srv/vms/app01.qcow2" bash -c "virsh domblklist app01 | awk '\$2 ~ /^\\//{print \$2}' | grep -qx /srv/vms/app01.qcow2"
  t "the disk was not copied back to the old place" test ! -e /var/lib/libvirt/images/app01.qcow2
  t "app01 still starts at boot (autostart)" bash -c "virsh dominfo app01 | grep -qE '^Autostart: +enable'"
}
