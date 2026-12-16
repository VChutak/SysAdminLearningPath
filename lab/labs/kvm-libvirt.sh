# title: Run VMs with KVM and libvirt: disks, snapshots, stopping
# machine: ubuntu
setup() {
  systemctl enable -q --now libvirtd || exit 1
  local v; for v in web01 stuck01; do
    virsh destroy "$v" >/dev/null 2>&1
    virsh undefine "$v" --snapshots-metadata --remove-all-storage >/dev/null 2>&1
  done
  rm -f /var/lib/libvirt/images/web01*.qcow2 /var/lib/libvirt/images/stuck01.qcow2
  # a guest that ignores ACPI shutdown requests (it has no OS to answer them)
  qemu-img create -q -f qcow2 /var/lib/libvirt/images/stuck01.qcow2 1G
  virt-install -q --name stuck01 --memory 128 --vcpus 1 --import --osinfo generic \
    --disk /var/lib/libvirt/images/stuck01.qcow2,bus=virtio --network none --graphics none \
    --virt-type qemu --noautoconsole >/dev/null 2>&1 || { echo "virt-install failed" >&2; exit 1; }
}
check() {
  local i=/var/lib/libvirt/images/web01.qcow2
  t "$i is a qcow2 disk of 10 GiB (virtual size)" bash -c "qemu-img info -U --output=json $i | jq -e '.format == \"qcow2\" and .\"virtual-size\" == 10737418240' >/dev/null"
  t "and it is thin: it uses less than 100 MiB on the host" bash -c "[ \$(qemu-img info -U --output=json $i | jq '.\"actual-size\"') -lt 104857600 ]"
  t "the VM web01 is running with 256 MiB and 1 vCPU" bash -c "[ \"\$(virsh domstate web01)\" = running ] && virsh dominfo web01 | grep -qE '^Max memory: +262144 KiB' && virsh dominfo web01 | grep -qE '^CPU\(s\): +1$'"
  t "web01 boots from that disk" bash -c "virsh domblklist web01 | awk '\$2 ~ /^\\//{print \$2}' | grep -qx $i"
  t "web01 starts when the host boots (autostart)" bash -c "virsh dominfo web01 | grep -qE '^Autostart: +enable'"
  t "web01 has a snapshot named clean, and it is the current one" bash -c "[ \"\$(virsh snapshot-current web01 --name 2>/dev/null)\" = clean ]"
  t "the data disk web01-data.qcow2 was created" test -f /var/lib/libvirt/images/web01-data.qcow2
  t "after the revert, web01 has only its one disk again" bash -c "[ \$(virsh domblklist web01 | awk '\$2 ~ /^\\//' | wc -l) -eq 1 ]"
  t "stuck01 is gone: undefined, and its disk deleted" bash -c "! virsh dominfo stuck01 >/dev/null 2>&1 && [ ! -e /var/lib/libvirt/images/stuck01.qcow2 ]"
}
