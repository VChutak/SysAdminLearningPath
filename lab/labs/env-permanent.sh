# title: Make variables permanent for a user
# machine: ubuntu
check() {
  local sh='runuser -u student -- bash -lic'
  t "EDITOR is vim in a new login shell" bash -c "$sh 'echo \$EDITOR' 2>/dev/null | tail -n1 | grep -qx vim"
  t "EDITOR is exported (child programs see it)" bash -c "$sh 'env' 2>/dev/null | grep -qx EDITOR=vim"
  t "HISTSIZE is 5000" bash -c "$sh 'echo \$HISTSIZE' 2>/dev/null | tail -n1 | grep -qx 5000"
  t "HISTTIMEFORMAT is set (history shows times)" bash -c "$sh 'echo \"[\$HISTTIMEFORMAT]\"' 2>/dev/null | tail -n1 | grep -qv '^\\[\\]\$'"
  t "set in student's own files, not system-wide" bash -c "! grep -rqs 'HISTSIZE=5000' /etc/profile /etc/profile.d /etc/bash.bashrc /etc/environment"
}
