# title: Create a user exactly to spec
# machine: ubuntu
setup() { userdel -r jdoe 2>/dev/null; groupdel devs 2>/dev/null; true; }
check() {
  t "group devs exists with GID 3001" bash -c "[ \"\$(getent group devs | cut -d: -f3)\" = 3001 ]"
  t "jdoe has UID 2001" bash -c "[ \"\$(id -u jdoe)\" = 2001 ]"
  t "full name (GECOS) is Jane Doe" bash -c "[ \"\$(getent passwd jdoe | cut -d: -f5 | cut -d, -f1)\" = 'Jane Doe' ]"
  t "shell /bin/bash, home /home/jdoe that exists and belongs to jdoe" bash -c "[ \"\$(getent passwd jdoe | cut -d: -f6,7)\" = '/home/jdoe:/bin/bash' ] && [ \"\$(stat -c %U /home/jdoe)\" = jdoe ]"
  t "jdoe is in devs (supplementary)" bash -c "id -nG jdoe | grep -qw devs"
  t "jdoe has a password set" bash -c "[ \"\$(passwd -S jdoe | awk '{print \$2}')\" = P ]"
  t "jdoe must change it at the first login" bash -c "chage -l jdoe | grep -i 'last password change' | grep -qi 'must be changed'"
}
