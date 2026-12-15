# title: Find answers in man, help and /usr/share/doc
# machine: ubuntu
HELPF=/root/answers/help.txt
answer() { [ "$(sed -n "s/^$1=//p" "$HELPF" | head -n1 | tr -d ' ')" = "$2" ]; }
check() {
  t "$HELPF exists" test -s "$HELPF"
  t "ls_by_size= the ls option that sorts by file size" answer ls_by_size -S
  t "crontab_format_section= the man section with the crontab file format" answer crontab_format_section 5
  t "read_timeout= the option of the read builtin that sets a timeout" answer read_timeout -t
  t "passwd_fields= how many colon-separated fields a line in /etc/passwd has" answer passwd_fields 7
  t "nginx_changelog= the full path of nginx's packaged changelog" bash -c "f=\$(sed -n 's/^nginx_changelog=//p' $HELPF); [ -n \"\$f\" ] && [ -f \"\$f\" ] && case \$f in /usr/share/doc/nginx*/changelog*) true;; *) false;; esac"
}
