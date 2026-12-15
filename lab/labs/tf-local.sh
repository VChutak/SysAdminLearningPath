# title: Terraform: init, plan, apply, and a variable
# machine: ubuntu
setup() { rm -rf /root/tf /srv/tf; mkdir -p /root/tf /srv/tf; echo "Work in /root/tf. The hashicorp/local provider is installed; no internet needed."; }
check() {
  local d=/root/tf
  t "main.tf declares a variable env with the default staging" bash -c "grep -Pzo 'variable\\s+\"env\"\\s*\\{[^}]*default\\s*=\\s*\"staging\"' $d/*.tf >/dev/null"
  t "the directory is initialised and has a state" bash -c "[ -d $d/.terraform ] && [ -s $d/terraform.tfstate ]"
  t "the state manages a local_file" bash -c "terraform -chdir=$d state list | grep -q '^local_file\\.'"
  t "/srv/tf/app-prod.conf exists and says env=prod" bash -c "grep -qx 'env=prod' /srv/tf/app-prod.conf"
  t "app-staging.conf is gone (changing env replaced the file)" bash -c "[ ! -e /srv/tf/app-staging.conf ]"
  t "the output config_path is /srv/tf/app-prod.conf" bash -c "[ \"\$(terraform -chdir=$d output -raw config_path)\" = /srv/tf/app-prod.conf ]"
  t "plan with -var env=prod reports no changes" bash -c "terraform -chdir=$d plan -input=false -var env=prod -detailed-exitcode >/dev/null"
}
