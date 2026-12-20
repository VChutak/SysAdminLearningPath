# Lab terminal from the website

The site has a terminal panel: press **Ctrl+`** or the terminal button in the
top bar on any page. It connects to your home lab machine, so you can run
`lab shell`, `lab break` and `lab verify` next to the notes, from your laptop or
your phone, wherever you are.

How it fits together:

    browser (site, HTTPS)  --wss-->  Tailscale  -->  ttyd on your lab machine  -->  tmux  -->  lab shell ...

- **ttyd** turns a command into a terminal you can open over a WebSocket.
- **Tailscale** makes it reachable from your own devices only, with an HTTPS
  address. Nothing is opened to the internet: no port forwarding on your router.
- **tmux** keeps the session alive. The site reloads when you follow a link, the
  panel reconnects, and you land back in the same shell with the same output.

## 1. Tailscale

Install Tailscale on the lab machine and on every device you study on (laptop,
phone), and sign in with the same account: <https://tailscale.com/download>.

In the Tailscale admin console, under **DNS**, turn on **MagicDNS** and
**HTTPS certificates**. `tailscale serve` needs both.

**Fedora** (Workstation 41 or newer):

    sudo dnf config-manager addrepo --from-repofile=https://pkgs.tailscale.com/stable/fedora/tailscale.repo
    sudo dnf install -y tailscale
    sudo systemctl enable --now tailscaled
    sudo tailscale up
    sudo tailscale set --operator=$USER     # run tailscale serve without sudo

## 2. ttyd and tmux

Run these where the `lab` command runs.

**Linux** (Ubuntu, Debian; on Fedora or RHEL use `dnf`):

    sudo apt install ttyd tmux

**Windows**: inside WSL (the Ubuntu you run `lab` from):

    sudo apt install ttyd tmux

Start it. `-W` lets you type (ttyd is read-only without it), `-i lo` listens
on this machine only, so the only way in is through Tailscale:

    cd ~/lab        # wherever your lab folder is
    ttyd -W -i lo -p 7681 tmux new -A -s lab

Leave it running and check it locally: open <http://localhost:7681> in a
browser on the same machine. You should get a shell.

## 3. Publish it to your devices

On the lab machine (on Windows, in PowerShell, not in WSL):

    tailscale serve --bg 7681

It prints an address like `https://homelab.tail1234.ts.net/`. On Windows,
WSL passes its `localhost` ports through to Windows, so this reaches ttyd in
WSL. If it does not, set `networkingMode=mirrored` under `[wsl2]` in
`%UserProfile%\.wslconfig` and run `wsl --shutdown`.

## 4. Tell the site

On the site: **Settings, Lab terminal, Address**. Put the address with `wss://`
in front and `/ws` at the end:

    wss://homelab.tail1234.ts.net/ws

Press Ctrl+` and you are in. The address syncs to your other devices; on your
phone, open the terminal from the button in the top bar.

## Keep it running

On a laptop, also stop it from sleeping while plugged in: GNOME Settings,
Power, turn off Automatic Suspend. To keep it awake with the lid closed on
power, add `HandleLidSwitchExternalPower=ignore` under `[Login]` in
`/etc/systemd/logind.conf.d/lid.conf` and restart `systemd-logind` (this logs
you out of the desktop). No firewalld or SELinux change is needed: ttyd
listens on localhost and Tailscale connects to it from the same machine.

On Linux, a user service starts it at login:

    mkdir -p ~/.config/systemd/user
    cp ttyd-lab.service ~/.config/systemd/user/
    systemctl --user daemon-reload
    systemctl --user enable --now ttyd-lab
    loginctl enable-linger "$USER"     # keep it running when you are logged out

Edit `WorkingDirectory=` in the file first if your lab folder is not `~/lab`.

On Windows, start `ttyd` in a WSL window when you want to study, or add it to
a Task Scheduler task that runs `wsl -e bash -lc "cd ~/lab && ttyd -W -i lo -p 7681 tmux new -A -s lab"`.

## Safety

This is a shell on your home machine. Keep it that way:

- Only `tailscale serve`, never `tailscale funnel`: funnel publishes it to the
  whole internet.
- Keep `-i lo` so ttyd is not reachable on your home network either.
- Do not add a router port forward for 7681.
- ttyd's own `-c user:password` does not work with the site: it checks the
  login on the WebSocket upgrade, which a browser on another site cannot send.
  Tailscale is the lock: only devices signed in to your account can connect.
- To cut access from a lost phone, remove it in the Tailscale admin console.

## When it does not connect

| The panel says | Check |
| --- | --- |
| Cannot reach the lab machine | The machine is on, Tailscale is connected on both ends (`tailscale status`), ttyd is running |
| The address must start with wss:// | Use the `https://` address from `tailscale serve`, with `wss://` instead of `https://` |
| The lab machine hung up right away | The command after ttyd fails: run `tmux new -A -s lab` by hand to see why |
| Connects, but you cannot type | Start ttyd with `-W` |
