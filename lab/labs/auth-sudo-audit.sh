# title: Who did what with sudo?
# machine: ubuntu
setup() {
  mkdir -p /root/answers; rm -f /root/answers/sudo.txt
  local users=(kim lee max nora) r g reader guesser u
  r=$((RANDOM % 4)); g=$(( (r + 1 + RANDOM % 3) % 4 ))
  reader=${users[$r]}; guesser=${users[$g]}
  echo "$reader $guesser" > "$LAB_STATE/sudo.answer"
  for u in "${users[@]}"; do
    logger -t sudo -p authpriv.notice -- "   $u : TTY=pts/1 ; PWD=/home/$u ; USER=root ; COMMAND=/usr/bin/systemctl status nginx"
    logger -t sudo -p authpriv.notice -- "   $u : TTY=pts/1 ; PWD=/home/$u ; USER=root ; COMMAND=/usr/bin/journalctl -u nginx"
  done
  logger -t sudo -p authpriv.notice -- "   $reader : TTY=pts/2 ; PWD=/tmp ; USER=root ; COMMAND=/usr/bin/cat /etc/shadow"
  logger -t sudo -p authpriv.notice -- "   $guesser : 3 incorrect password attempts ; TTY=pts/3 ; PWD=/home/$guesser ; USER=root ; COMMAND=/usr/bin/su -"
}
check() {
  local reader guesser; read -r reader guesser < "$LAB_STATE/sudo.answer"
  t "shadow= the user who read /etc/shadow through sudo" bash -c "grep -qx 'shadow=$reader' /root/answers/sudo.txt"
  t "badpass= the user with 3 incorrect sudo password attempts" bash -c "grep -qx 'badpass=$guesser' /root/answers/sudo.txt"
}
