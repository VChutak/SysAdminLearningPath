# title: Find a file deep in a tree and read it
# machine: ubuntu
setup() {
  rm -rf /srv/maze; mkdir -p /root/answers
  local code d
  code=$(tr -dc 'A-Z0-9' </dev/urandom | head -c 8)
  echo "$code" > "$LAB_STATE/basic-commands-find.code"
  for d in north south east west; do mkdir -p "/srv/maze/$d/"{old,new,tmp}/{a,b,c}; done
  find /srv/maze -type d -exec sh -c 'echo decoy > "$1/notes.txt"' _ {} \;
  echo "$code" > /srv/maze/west/tmp/b/treasure
}
check() {
  local code; code=$(cat "$LAB_STATE/basic-commands-find.code" 2>/dev/null)
  t "/root/answers/treasure.txt exists" test -s /root/answers/treasure.txt
  t "it holds the code from the file named treasure under /srv/maze" grep -qx "$code" /root/answers/treasure.txt
  t "/srv/maze was left as it was" test -f /srv/maze/west/tmp/b/treasure
}
