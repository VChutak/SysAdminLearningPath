# title: Move and rename a messy batch of files
# machine: ubuntu
setup() {
  rm -rf /srv/photos /srv/archive; mkdir -p /srv/photos/sub
  cd /srv/photos || exit 1
  local i
  for i in 1 2 3; do echo "photo $i" > "IMG 00$i.JPG"; done
  echo "draft" > ./-draft.txt
  echo "keep me" > notes.TXT
  echo "nested" > sub/IMG\ 004.JPG
}
check() {
  t "/srv/archive/2026 exists" test -d /srv/archive/2026
  t "the three top-level .JPG photos are in /srv/archive/2026, names unchanged" bash -c 'for i in 1 2 3; do [ -f "/srv/archive/2026/IMG 00$i.JPG" ] || exit 1; done'
  t "no .JPG is left at the top of /srv/photos" bash -c '! ls /srv/photos/*.JPG'
  t "the photo in sub/ stayed where it was" test -f "/srv/photos/sub/IMG 004.JPG"
  t "notes.TXT is renamed to notes.txt" bash -c '[ -f /srv/photos/notes.txt ] && [ ! -e /srv/photos/notes.TXT ]'
  t "the file named -draft.txt is in /srv/archive" test -f /srv/archive/-draft.txt
}
