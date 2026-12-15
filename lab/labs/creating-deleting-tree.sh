# title: Build a tree in one go, delete everything but one file
# machine: ubuntu
setup() {
  rm -rf /srv/project /srv/junk; mkdir -p /srv/junk/cache/a /srv/junk/.hidden
  cd /srv/junk || exit 1
  touch keep.conf old.log cache/a/blob .hidden/x ./-rf
}
check() {
  local d
  for d in src docs tests; do t "/srv/project/$d/README.md exists" test -f "/srv/project/$d/README.md"; done
  t "/srv/project/secrets is mode 700" bash -c '[ "$(stat -c %a /srv/project/secrets)" = 700 ]'
  t "/srv/junk/keep.conf is still there" test -f /srv/junk/keep.conf
  t "nothing else is left in /srv/junk (hidden files and -rf too)" bash -c '[ "$(find /srv/junk -mindepth 1 | wc -l)" -eq 1 ]'
}
