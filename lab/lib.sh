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
