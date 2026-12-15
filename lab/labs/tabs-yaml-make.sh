# title: Tabs out of YAML, tabs kept in a Makefile
# machine: ubuntu
setup() {
  mkdir -p /root/practice/build; cd /root/practice/build || exit 1
  printf 'app:\n\tname: shop\n\tport: 8080\n' > config.yaml
  printf 'all: hello\n\nhello:\n\techo "built" > out.txt\n\nclean:\n\trm -f out.txt\n' > Makefile
  printf 'line one\n    indented four\n' > notes.txt
}
check() {
  local d=/root/practice/build
  t "config.yaml has no tabs and parses as YAML" bash -c "! grep -qP '\\t' $d/config.yaml && python3 -c \"import yaml; assert yaml.safe_load(open('$d/config.yaml'))['app']['port']==8080\""
  t "Makefile recipes still start with a tab" bash -c "[ \$(grep -cP '^\\t' $d/Makefile) -eq 2 ]"
  t "make still works" bash -c "cd $d && make -s && grep -q built out.txt"
}
