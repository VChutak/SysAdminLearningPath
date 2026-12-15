# title: Lock down a payroll folder
# machine: ubuntu
setup() {
  getent group finance >/dev/null || groupadd finance
  id anna >/dev/null 2>&1 || useradd -m -s /bin/bash -G finance anna
  rm -rf /srv/payroll; mkdir -p /srv/payroll/scripts
  echo "name,salary" > /srv/payroll/report.csv
  printf '#!/bin/sh\necho payroll run\n' > /srv/payroll/scripts/run.sh
  chmod -R 777 /srv/payroll
}
check() {
  local d=/srv/payroll
  t "$d is owned by root:finance, mode 750" bash -c "[ \"\$(stat -c %U:%G:%a $d)\" = root:finance:750 ]"
  t "report.csv is root:finance, mode 640" bash -c "[ \"\$(stat -c %U:%G:%a $d/report.csv)\" = root:finance:640 ]"
  t "scripts/ is root:finance, mode 750" bash -c "[ \"\$(stat -c %U:%G:%a $d/scripts)\" = root:finance:750 ]"
  t "run.sh is root:finance, mode 750" bash -c "[ \"\$(stat -c %U:%G:%a $d/scripts/run.sh)\" = root:finance:750 ]"
  t "anna (finance) can read the report and run the script" bash -c "runuser -u anna -- cat $d/report.csv && runuser -u anna -- $d/scripts/run.sh"
  t "anna cannot change the report" bash -c "! runuser -u anna -- sh -c 'echo x >> $d/report.csv'"
  t "student (not in finance) cannot even list the folder" bash -c "! runuser -u student -- ls $d"
}
