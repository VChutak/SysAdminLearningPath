# title: Undo a bad config change with git
# machine: ubuntu
setup() {
  rm -rf /srv/app-config /srv/git; mkdir -p /root/answers /srv/git; rm -f /root/answers/git.txt
  local r=/srv/app-config culprit; culprit=$(shuf -n1 -e "Dana Novak" "Eve Lindqvist" "Femi Okafor")
  git init -q -b main "$r"; cd "$r" || return
  as() { git -c user.name="$1" -c user.email="$(echo "$1" | tr 'A-Z ' 'a-z.')@example.com" commit -q -am "$2"; }
  printf 'port=8080\nworkers=4\n' > app.conf; printf '# App configuration\n' > README.md
  git add .; as "Alice Moreau" "Initial configuration"
  sed -i 's/workers=4/workers=8/' app.conf; as "Bob Tanaka" "More workers for the holiday traffic"
  sed -i 's/port=8080/port=99999/' app.conf; as "$culprit" "Tune listener"
  git rev-parse HEAD > "$LAB_STATE/git-config.bad"; echo "$culprit" >> "$LAB_STATE/git-config.bad"
  printf 'level=info\n' > logging.conf; printf 'API_KEY=sk-live-4f9a1c\n' > secret.key
  git add logging.conf secret.key; as "Alice Moreau" "Add logging config and the API key"
  git clone -q --bare "$r" /srv/git/app-config.git; git remote add origin /srv/git/app-config.git; git fetch -q origin
  git branch -q -u origin/main
  echo "The repository is $r (remote: /srv/git/app-config.git). The app does not start since a recent change."
}
check() {
  local r=/srv/app-config bad who; bad=$(sed -n 1p "$LAB_STATE/git-config.bad"); who=$(sed -n 2p "$LAB_STATE/git-config.bad")
  t "app.conf is back to port=8080, and keeps workers=8" bash -c "[ \"\$(cat $r/app.conf)\" = \"\$(printf 'port=8080\\nworkers=8')\" ]"
  t "it was undone with git revert: the bad commit is still in the history" bash -c "git -C $r merge-base --is-ancestor $bad HEAD && git -C $r log --format=%B | grep -q 'This reverts commit $bad'"
  t "secret.key is no longer tracked by git, but still on disk" bash -c "! git -C $r ls-files --error-unmatch secret.key 2>/dev/null && [ -s $r/secret.key ]"
  t ".gitignore keeps *.key files out (git check-ignore)" bash -c "git -C $r check-ignore -q other.key && git -C $r ls-files --error-unmatch .gitignore"
  t "everything is committed (git status is clean)" bash -c "[ -z \"\$(git -C $r status --porcelain)\" ]"
  t "and pushed: the remote's main is your HEAD" bash -c "[ \"\$(git -C /srv/git/app-config.git rev-parse main)\" = \"\$(git -C $r rev-parse HEAD)\" ]"
  t "/root/answers/git.txt names who made the bad change" bash -c "grep -qiF '$who' /root/answers/git.txt"
}
