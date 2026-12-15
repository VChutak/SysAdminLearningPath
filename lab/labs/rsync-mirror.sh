# title: Mirror a directory with rsync
# machine: ubuntu
setup() {
  rm -rf /srv/site /var/www/mirror; mkdir -p /srv/site/css /var/www/mirror/old
  echo home > /srv/site/index.html; echo about > /srv/site/about.html; echo 'body{}' > /srv/site/css/main.css
  echo scratch > /srv/site/draft.tmp; echo scratch > /srv/site/css/x.tmp
  echo stale > /var/www/mirror/removed-page.html; echo stale > /var/www/mirror/old/thing
  echo outdated > /var/www/mirror/index.html
}
check() {
  local m=/var/www/mirror
  t "index.html, about.html and css/main.css match the source" bash -c "cmp -s /srv/site/index.html $m/index.html && cmp -s /srv/site/about.html $m/about.html && cmp -s /srv/site/css/main.css $m/css/main.css"
  t "files that no longer exist in the source are gone from the mirror" bash -c "[ ! -e $m/removed-page.html ] && [ ! -e $m/old ]"
  t "no .tmp files were copied" bash -c "! find $m -name '*.tmp' | grep -q ."
  t "no extra nesting ($m/site does not exist)" test ! -e $m/site
}
