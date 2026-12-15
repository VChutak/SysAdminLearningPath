# title: A tmux session for maintenance work
# machine: ubuntu
setup() { tmux kill-server 2>/dev/null || true; }
check() {
  t "a tmux session named maint exists" tmux has-session -t maint
  t "it has two windows" bash -c "[ \$(tmux list-windows -t maint | wc -l) -eq 2 ]"
  t "one window is named logs" bash -c "tmux list-windows -t maint -F '#W' | grep -qx logs"
  t "the logs window is following the journal (journalctl -f)" bash -c "for p in \$(tmux list-panes -t maint:logs -F '#{pane_pid}'); do tr '\\0' ' ' < /proc/\$p/cmdline | grep -q 'journalctl.*-f' && exit 0; pgrep -P \$p -f 'journalctl.*-f' >/dev/null && exit 0; done; exit 1"
  t "you are detached (no client attached)" bash -c "[ -z \"\$(tmux list-clients -t maint)\" ]"
}
