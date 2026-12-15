# title: Find what filled the disk
# machine: ubuntu
setup() {
  mountpoint -q /srv/data || { mkdir -p /srv/data && mount -t tmpfs -o size=120m tmpfs /srv/data; }
  rm -rf /srv/data/*
  local d
  for d in app1 app2 app3 shared; do mkdir -p /srv/data/$d/releases; head -c 3M /dev/urandom > /srv/data/$d/current.db; done
  local big=app$((RANDOM % 3 + 1)); echo "$big" > "$LAB_STATE/disk.big"
  for d in 1 2 3 4; do head -c 21M /dev/zero > /srv/data/$big/releases/build-$d.bak; done
  touch -d '-40 days' /srv/data/$big/releases/build-{1,2,3}.bak
  head -c 2M /dev/zero > /srv/data/shared/keep.bak
}
check() {
  local big; big=$(cat "$LAB_STATE/disk.big")
  t "/srv/data is below 50% used" bash -c "[ \$(df --output=pcent /srv/data | tail -n1 | tr -dc 0-9) -lt 50 ]"
  t "the three .bak files older than 30 days in /srv/data/$big are deleted" bash -c "! ls /srv/data/$big/releases/build-{1,2,3}.bak 2>/dev/null"
  t "the newest backup (build-4.bak) was kept" test -f "/srv/data/$big/releases/build-4.bak"
  t "the databases and shared/keep.bak were not touched" bash -c "ls /srv/data/app{1,2,3}/current.db /srv/data/shared/keep.bak"
}
