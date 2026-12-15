# title: A contractor account with an end date
# machine: ubuntu
setup() { id contractor >/dev/null 2>&1 || useradd -m -s /bin/bash contractor; chage -E -1 -M 99999 -W 7 contractor; }
check() {
  local s; s=$(getent shadow contractor)
  t "the account expires on 2027-06-30" bash -c "chage -l contractor | grep -i 'account expires' | grep -q 'Jun 30, 2027'"
  t "the password must be changed every 90 days" bash -c "[ \"\$(echo '$s' | cut -d: -f5)\" = 90 ]"
  t "with a warning 14 days before" bash -c "[ \"\$(echo '$s' | cut -d: -f6)\" = 14 ]"
}
