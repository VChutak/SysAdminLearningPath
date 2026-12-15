# title: Repair a YAML file mangled by a paste
# machine: ubuntu
setup() {
  mkdir -p /root/practice
  printf 'services:\n  web:\n      image: nginx:1.27\n    ports:\n\t- "8080:80"\n  db:\n    image: postgres:17\n      environment:\n        POSTGRES_DB: shop\n' > /root/practice/compose.yaml
}
check() {
  local f=/root/practice/compose.yaml
  t "the file has no tab characters" bash -c "! grep -qP '\\t' $f"
  t "it parses as YAML" python3 -c "import yaml,sys; yaml.safe_load(open('$f'))"
  t "web has image nginx:1.27 and ports [\"8080:80\"]" python3 -c "import yaml; w=yaml.safe_load(open('$f'))['services']['web']; assert w=={'image':'nginx:1.27','ports':['8080:80']}"
  t "db has image postgres:17 and POSTGRES_DB shop" python3 -c "import yaml; d=yaml.safe_load(open('$f'))['services']['db']; assert d=={'image':'postgres:17','environment':{'POSTGRES_DB':'shop'}}"
}
