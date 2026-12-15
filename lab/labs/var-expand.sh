# title: Take a path apart with parameter expansion
# machine: ubuntu
setup() { rm -f /usr/local/bin/pathparts; }
check() {
  local s=/usr/local/bin/pathparts
  # shellcheck disable=SC2329  # called through t below
  run_case() { [ "$("$s" "$1")" = "$(printf '%s\n%s\n%s\n%s' "$2" "$3" "$4" "$5")" ]; }
  t "$s is an executable script" test -x "$s"
  t "/var/log/archive.tar.gz -> /var/log, archive.tar.gz, archive.tar, gz" run_case /var/log/archive.tar.gz /var/log archive.tar.gz archive.tar gz
  t "a path you have not seen: /srv/backups/db 2026.sql" run_case "/srv/backups/db 2026.sql" /srv/backups "db 2026.sql" "db 2026" sql
  t "/etc/hosts (no extension: the last two lines are hosts and empty)" run_case /etc/hosts /etc hosts hosts ""
  t "with no argument it prints an error to stderr and exits non-zero" bash -c "out=\$($s 2>/dev/null); rc=\$?; err=\$($s 2>&1 >/dev/null); [ \$rc -ne 0 ] && [ -z \"\$out\" ] && [ -n \"\$err\" ]"
  t "it uses \${...} expansion, not basename, dirname, cut, sed or awk" bash -c "! grep -vE '^\s*#' $s | grep -qwE 'basename|dirname|cut|sed|awk'"
}
