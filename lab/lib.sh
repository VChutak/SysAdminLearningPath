# Helpers available to every lab and break-fix script. The lab command sends
# this file, then the script, then a call to lab_main, to the machine's bash.
# Runs as root inside the lab machine. Not meant to be run on its own.
umask 022   # container exec sessions start with 0000
LAB_STATE=/var/lib/lab
mkdir -p "$LAB_STATE"
LAB_FAILED=()
LAB_N=0
LAB_PASSED=()

# t "what is checked" command...   one check; the command's output is hidden
t() {
  local what=$1; shift
  LAB_N=$((LAB_N + 1))
  if "$@" >/dev/null 2>&1; then
    printf '  \033[32mPASS\033[0m %d. %s\n' "$LAB_N" "$what"; LAB_PASSED+=("$LAB_N")
  else
    printf '  \033[31mFAIL\033[0m %d. %s\n' "$LAB_N" "$what"; LAB_FAILED+=("$LAB_N")
  fi
}
# as_student command...   run as the unprivileged user
as_student() { runuser -u student -- bash -lc "$*"; }
# file_mode path -> octal mode, e.g. 640
file_mode() { stat -c %a "$1"; }
owner_of() { stat -c %U:%G "$1"; }
is_distro() { grep -qi "^ID=.*$1" /etc/os-release || grep -qi "^ID_LIKE=.*$1" /etc/os-release; }

# lab_disks -> the two spare 5 GB disks of a Vagrant VM, one per line (whole
# disks, not the one holding /). To choose others, list them in /etc/lab-disks
# inside the machine, one per line.
lab_disks() {
  if [ -s /etc/lab-disks ]; then grep -v '^#' /etc/lab-disks | grep .; return; fi
  local root; root=$(lsblk -npso NAME "$(findmnt -nvo SOURCE /)" 2>/dev/null | tail -1)
  lsblk -dbnpo NAME,TYPE,SIZE | awk -v r="$root" '$2=="disk" && $1!=r && $3>=4e9 && $3<=6e9 {print $1}' | head -2
}
# lab_wipe_disks: undo earlier storage labs on the spare disks so setup starts clean
lab_wipe_disks() {
  local d
  for d in $(lab_disks); do
    lsblk -lnpo NAME,MOUNTPOINT "$d" | awk '$2!=""{print $2}' | sort -r | while read -r m; do umount -l "$m"; done
    lsblk -lnpo NAME,TYPE "$d" | awk '$2=="crypt"{print $1}' | while read -r c; do cryptsetup close "$c"; done
    lsblk -lnpo NAME "$d" | while read -r n; do swapoff "$n" 2>/dev/null; done
  done
  local disks parts md vg; mapfile -t disks < <(lab_disks); [ ${#disks[@]} -gt 0 ] || { echo "No spare 5 GB disks found. Start the VM with VAGRANT_EXPERIMENTAL=disks vagrant up, or list the disks to use in /etc/lab-disks." >&2; exit 1; }
  for md in $(lsblk -lnpo NAME,TYPE "${disks[@]}" | awk '$2 ~ /^raid/{print $1}' | sort -u); do mdadm --stop "$md"; done
  mapfile -t parts < <(lsblk -lnpo NAME "${disks[@]}")
  for vg in $(pvs --noheadings -o vg_name "${parts[@]}" 2>/dev/null | sort -u); do vgremove -fy "$vg"; done
  for d in $(lab_disks); do
    lsblk -lnpo NAME "$d" | tac | while read -r n; do mdadm --zero-superblock "$n" 2>/dev/null; wipefs -aq "$n"; done
  done
  udevadm settle 2>/dev/null; true
}
# lab_fstab_clean pattern: drop fstab/crypttab lines an earlier run of a lab added
lab_fstab_clean() { sed -i "\\|$1|d" /etc/fstab; [ -f /etc/crypttab ] && sed -i "\\|$1|d" /etc/crypttab; systemctl daemon-reload; true; }

# lab_base_image: build localhost/lab-base, a tiny busybox image, so container
# labs need no registry or network. It has sh, httpd, and the usual applets.
lab_base_image() {
  podman image exists localhost/lab-base && return
  local d c; d=$(mktemp -d); mkdir -p "$d/bin" "$d/tmp" "$d/www"
  cp /bin/busybox "$d/bin/"
  for c in $(/bin/busybox --list); do [ "$c" = busybox ] || ln -s busybox "$d/bin/$c"; done
  tar -C "$d" -c . | podman import -q -c 'ENV PATH=/bin' -c 'CMD ["sh"]' - localhost/lab-base >/dev/null
  rm -rf "$d"
}

lab_main() {
  local action=$1 id=$2
  case $action in
    setup)
      if declare -F setup >/dev/null; then setup; fi
      echo "Ready. Do the task, then run: lab check $id" ;;
    check)
      echo "Checking $id on $(hostname)"
      check
      if [ ${#LAB_FAILED[@]} -eq 0 ]; then
        date +%s > "$LAB_STATE/$id.passed"
        echo; echo "LAB $id PASS"
      else
        local IFS=,
        echo; echo "LAB $id FAIL ${LAB_FAILED[*]}"
        echo "Fix the failed checks and run it again. Paste only a PASS line into the page."
      fi ;;
    break)
      rm -f "$LAB_STATE/$id.hints"
      do_break
      date +%s > "$LAB_STATE/$id.start"
      echo "Broken. Read the ticket on the Break-fix page, then investigate in: lab shell"
      echo "When you think it is fixed: lab verify $id" ;;
    hintcount)
      local n; n=$(cat "$LAB_STATE/$id.hints" 2>/dev/null || echo 0)
      echo $((n + 1)) > "$LAB_STATE/$id.hints"; echo $((n + 1)) ;;
    verify)
      if [ ! -f "$LAB_STATE/$id.start" ]; then echo "Not started: run lab break $id first."; exit 1; fi
      echo "Verifying $id on $(hostname)"
      verify
      local start hints mins
      start=$(cat "$LAB_STATE/$id.start"); hints=$(cat "$LAB_STATE/$id.hints" 2>/dev/null || echo 0)
      mins=$(( ($(date +%s) - start + 59) / 60 ))
      if [ ${#LAB_FAILED[@]} -eq 0 ]; then
        echo; echo "BREAKFIX $id PASS ${mins}m hints $hints"
      else
        echo; echo "Not fixed yet (${mins} min so far). Keep going, or: lab hint $id"
      fi ;;
    *) echo "unknown action $action"; exit 2 ;;
  esac
}
