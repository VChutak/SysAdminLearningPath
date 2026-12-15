# title: Copy a tree and keep everything
# machine: ubuntu
setup() {
  rm -rf /srv/app-data /backup/app-data; mkdir -p /srv/app-data/conf /backup
  cd /srv/app-data || exit 1
  echo secret > conf/.env; chmod 600 conf/.env
  echo data > records.db; chown nobody records.db; chmod 640 records.db
  ln -s conf/.env current-env
  touch -d '2024-03-01 12:00' records.db conf
}
check() {
  local s=/srv/app-data b=/backup/app-data
  t "$b exists with the hidden file conf/.env" test -f $b/conf/.env
  t "owners and modes are kept" bash -c "[ \"\$(stat -c %U:%a $b/records.db)\" = nobody:640 ] && [ \"\$(stat -c %a $b/conf/.env)\" = 600 ]"
  t "timestamps are kept" bash -c "[ \$(stat -c %Y $b/records.db) -eq \$(stat -c %Y $s/records.db) ]"
  t "current-env is still a symlink, not a copy of the file" test -L $b/current-env
  t "nothing ended up nested as $b/app-data" test ! -e $b/app-data
}
