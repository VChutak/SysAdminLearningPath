# title: A tar backup you can restore
# machine: ubuntu
setup() {
  rm -rf /srv/project /backup/project.tar.gz /restore; mkdir -p /srv/project/src /backup
  echo 'print(1)' > /srv/project/src/app.py; echo 'KEY=1' > /srv/project/.env; chmod 600 /srv/project/.env
  dd if=/dev/zero of=/srv/project/cache.bin bs=1k count=200 status=none
}
check() {
  local a=/backup/project.tar.gz
  t "$a is a gzip-compressed tar archive" bash -c "file -b $a | grep -qi gzip && tar -tzf $a >/dev/null"
  t "paths inside start with project/ (not /srv/...)" bash -c "tar -tzf $a | head -n1 | grep -q '^project/' && ! tar -tzf $a | grep -q '^/'"
  t "the hidden .env is in it" bash -c "tar -tzf $a | grep -qx 'project/.env'"
  t "cache.bin was excluded" bash -c "! tar -tzf $a | grep -q cache.bin"
  t "it was restored into /restore/project, with .env still mode 600" bash -c "[ -f /restore/project/src/app.py ] && [ \"\$(stat -c %a /restore/project/.env)\" = 600 ]"
}
