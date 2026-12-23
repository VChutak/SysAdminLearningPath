---
title: "SSH & Tunneling"
parent: "[[13 - Networking]]"
status: sub-node
difficulty: medium
aliases:
  - "SSH"
  - "SSH & Tunneling (sshd Hardening, ed25519 Keys, ProxyJump Bastions & Port Forwarding)"
  - "SSH Hardening"
  - "SSH Tunneling"
tags: [devops, linux, rhcsa, linux-plus, ssh, sshd, ssh-keygen, port-forwarding, proxyjump, bastion, security, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# SSH & Tunneling (`sshd` Hardening, `ed25519` Keys, `ProxyJump` Bastions & Port Forwarding)

**Parent:** [[13 - Networking]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Bastions)
> **OpenSSH (`ssh` / `sshd`)** is the administrative backbone of Linux infrastructure and a **core objective for RHCSA (EX200) and CompTIA Linux+**: connecting to remote systems, **key-based authentication**, server-side hardening in `/etc/ssh/sshd_config.d/`, SELinux/firewall handling of non-standard ports, and **port-forwarding tunnels**. Mastering `~/.ssh/config`, `ProxyJump (-J)` and `ssh-agent` lets you reach locked-down private networks safely **without copying private keys onto bastion hosts**.

> [!abstract] What you will be able to do after this note
> - Create and deploy **Ed25519 keys**, and fix the **permission and SELinux problems** that silently break key login
> - **Harden `sshd`** with drop-in files, and **test safely** so you never lock yourself out
> - Use **`~/.ssh/config`**, **`ProxyJump`** and **multiplexing** to reach private hosts through a bastion
> - Build **local (`-L`), remote (`-R`) and dynamic (`-D`)** tunnels, and know what each one exposes
> - Verify **host keys**, diagnose failures with `ssh -vvv` and the **server logs**, and change the **port** the right way on RHEL and Ubuntu

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Access remote systems using SSH**, **configure key-based authentication**, secure SSH with `sshd_config`, **SELinux port labelling** (`semanage port`), firewall rules for the SSH port |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration; **3.3** OS hardening; **3.5** Cryptography. Topics: SSH client/server configuration, keys, `scp`/`sftp`, **SSH tunnels / port forwarding**, host-key management, hardening |
> | **LPIC-1 (v5.0)** | **110.3** Securing data with encryption. Topics: `ssh-keygen`, `ssh-agent`, `ssh-add`, `authorized_keys`, host keys, port forwarding (110.3 also covers GPG) |
> | **LFCS** | Networking: Configure the OpenSSH server and client; Networking: Configure packet filtering, port redirection, and NAT |

> [!warning] Exam tip
> Port forwarding is classic **Linux+** material; the RHCSA concentrates on **key login, `sshd` settings, SELinux (`ssh_port_t`) and firewalld for a changed port**. Whatever you change, finish with a **new** SSH connection test from a second terminal.

---

## 0. Set Up a Practice Area

You need **two Linux machines or VMs** (a client and a server) that can reach each other, or one VM plus your own computer. A third VM lets you practise a bastion. Never test `sshd` changes on a remote production host without a **console** or a second open session.
```bash
# On the SERVER (RHEL-family / Ubuntu): is sshd installed, running and listening?
sudo dnf install -y openssh-server                 # RHEL, if missing      |   sudo apt install -y openssh-server   # Ubuntu
systemctl status sshd 2>/dev/null || systemctl status ssh          # RHEL: sshd.service   Ubuntu: ssh.service (alias sshd)
sudo ss -tlnp | grep ':22'                         # listening on port 22?
sudo firewall-cmd --list-services | grep ssh       # RHEL firewalld  |   sudo ufw status      # Ubuntu
sudo useradd -m deploy && sudo passwd deploy       # a lab user (set a password for the first login)
# On the CLIENT:
ssh -V                                             # OpenSSH version (RHEL 9: 8.7, RHEL 10: 9.9, Ubuntu 22.04: 8.9, 24.04: 9.6)
ssh deploy@SERVER_IP                               # first connection: you will be asked to verify the host key
```
`ssh -G HOST` is a very handy tool: it prints the **effective client configuration** for HOST after all `~/.ssh/config` rules, without connecting. `sudo sshd -T` does the same for the **server**.

---

## 1. Key-Based Authentication (`ed25519`, `ssh-copy-id` & `ssh-agent`)

> [!model] Mental model: the private key never leaves; the server only checks a signature
> With key login, the server stores your **public** key in `~/.ssh/authorized_keys`. At login it sends a challenge, your client signs it with the **private** key, and the server checks the signature. The private key never crosses the network, so a compromised server cannot steal it. Tunnels reuse that encrypted connection to carry other traffic: `-L` brings a remote port to your machine, `-R` exposes a local port on the remote side.

```flow
dir: right
title: ssh -L 5432:db.internal:5432 bastion
your laptop | localhost:5432
-> encrypted SSH
bastion | forwards the connection
-> plain TCP inside the network
db.internal:5432 | sees the bastion as the client
```

**How it works:** you keep a **private key** (never leaves your machine) and put the matching **public key** in `~/.ssh/authorized_keys` on the server. The server challenges you; only the holder of the private key can answer.

```bash
# 1. Generate a modern Ed25519 key pair; set a PASSPHRASE when asked (it protects the key if the laptop is stolen):
ssh-keygen -t ed25519 -C "alice@workstation-2026" -f ~/.ssh/id_ed25519
ssh-keygen -lf ~/.ssh/id_ed25519.pub              # show the key's fingerprint

# 2. Deploy the PUBLIC key to the server (creates ~/.ssh and authorized_keys with the right modes):
ssh-copy-id -i ~/.ssh/id_ed25519.pub deploy@10.0.10.50

# 3. Test with the key (and with passwords disabled, to be sure it is the KEY that works):
ssh -i ~/.ssh/id_ed25519 -o PasswordAuthentication=no deploy@10.0.10.50

# 4. Load the decrypted key into memory ONCE per session via ssh-agent (8-hour lifetime):
eval "$(ssh-agent -s)"
ssh-add -t 8h ~/.ssh/id_ed25519
ssh-add -l                       # list loaded key fingerprints
```
**Notes on keys:**
- **Ed25519** is the recommended default (small, fast, strong). Use **RSA 3072+ bits** only for very old systems; avoid DSA. **FIDO2 hardware keys** (`ssh-keygen -t ed25519-sk`) add a physical touch requirement. Systems in **FIPS mode** may restrict which key types are allowed: check your release.
- **Without `ssh-copy-id`** (it is not always installed): `cat ~/.ssh/id_ed25519.pub | ssh deploy@HOST 'mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys'`.
- **`AddKeysToAgent yes`** in `~/.ssh/config` loads keys into the agent on first use. Desktop sessions often already run an agent (GNOME Keyring, `gpg-agent`).
- **Never** copy the **private** key to servers, chat, or Git repositories. One private key per person and device is easier to revoke than a shared one.
- **`authorized_keys` options** limit what a key can do: `from="203.0.113.0/24",restrict,command="/usr/local/bin/backup.sh" ssh-ed25519 AAAA...` (`restrict` turns off forwarding, PTY and agent use; add back only what you need).

> [!danger] Strict SSH file permission requirements (silent failure trap!)
> With `StrictModes yes` (the default) `sshd` **ignores `authorized_keys`** (you fall back to a password prompt or get `Permission denied (publickey)`) if the home directory, `~/.ssh` or the file is **writable by group/others** or **owned by the wrong user**:
> - **`~` (`/home/deploy`):** not group/world writable (`755` or `700` is fine)
> - **`~/.ssh`:** **`700`**
> - **`~/.ssh/authorized_keys`:** **`600`** (or at least not writable by others), owned by the user
> - **Client:** the private key **`~/.ssh/id_ed25519` must be `600`** or ssh refuses it ("UNPROTECTED PRIVATE KEY FILE"); `~/.ssh/config` must not be writable by others.
>
> **On RHEL (SELinux) also check the labels** if you created the files by copying or from a script: `ls -dZ ~/.ssh ~/.ssh/authorized_keys` should show `ssh_home_t`; fix with **`restorecon -Rv ~/.ssh`**.

**Host keys and `known_hosts` (the other half of trust):**
```bash
ssh deploy@HOST            # first time: "The authenticity of host ... can't be established. Fingerprint SHA256:..."
                           # compare it with the real fingerprint (on the server: ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub)
ssh-keyscan -t ed25519 HOST >> ~/.ssh/known_hosts           # pre-load a host key (verify the fingerprint out of band!)
ssh-keygen -R HOST                                           # remove an old entry after a legitimate rebuild
```
`WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!` means the server's key differs from the one you saved: a **rebuilt or re-imaged server** (most common, for example a reused IP in the cloud) or a **man-in-the-middle**. Verify before you remove the old entry.

---

> [!lab] Lab `ssh-keylogin`: Key-based login for a deploy user
> As `student`, create an Ed25519 key. Let it log in as `deploy` on this machine (deploy has no password) with correct ownership and permissions, then test `ssh deploy@localhost`.
>
> ```bash
> lab setup ssh-keylogin
> lab shell
> lab check ssh-keylogin
> ```
>
> - [ ] Lab `ssh-keylogin` passed

## 2. Production `sshd` Server Hardening (`/etc/ssh/sshd_config.d/`)

RHEL 9+ and Ubuntu 22.04+ read drop-in files from **`/etc/ssh/sshd_config.d/*.conf`** through an `Include` line near the **top** of `/etc/ssh/sshd_config`. Because OpenSSH uses **first match wins** for most options, **files that sort first (alphabetically) win**, and so do settings that appear before later lines in the main file.

```sshdconfig
# /etc/ssh/sshd_config.d/10-hardening.conf
# (put comments on their own lines; trailing comments after a value are not safe on every version)

# Block direct root logins (use 'prohibit-password' only if automation needs root keys)
PermitRootLogin no
# Keys only: removes password guessing as an attack path
PasswordAuthentication no
# OpenSSH 8.7+ name; older releases (RHEL 8, Ubuntu 20.04) call this ChallengeResponseAuthentication
KbdInteractiveAuthentication no
PubkeyAuthentication yes
MaxAuthTries 3
LoginGraceTime 30
# Only these groups may log in (be sure YOUR group is on the list!)
AllowGroups platform-sre deploy
X11Forwarding no
# Needed on a bastion for ProxyJump and -L; consider 'no' (or PermitOpen) on ordinary servers
AllowTcpForwarding yes
# Probe every 300 s; drop the session after 3 unanswered probes (15 min of an unresponsive client)
ClientAliveInterval 300
ClientAliveCountMax 3
```
> [!warning] Watch out
> - Drop-ins are parsed before the main directives **only when the `Include` is at the top** of `sshd_config` (it is on current RHEL and Ubuntu). Always confirm the **effective** value with `sudo sshd -T`.
> - **Name collisions:** vendor files such as `50-redhat.conf` (RHEL), `50-cloud-init.conf` (Ubuntu cloud images, often sets `PasswordAuthentication yes`) or `01-*.conf` files from images can override or be overridden by yours. For most keywords the first value read wins, so name your file to sort **before** the one you need to beat (`01-`/`10-`), then check with `sshd -T`.
> - Avoid trailing `# comments` after values; several versions treat them as part of the value.
> - Disabling passwords removes **password guessing**, but bots still connect and fill logs. Combine with firewall source restrictions, `fail2ban`/`sshguard`, and non-exposed management networks.
> - `ClientAliveInterval` detects **unresponsive** clients, not idle users: a connected but idle user stays logged in. For an idle timeout use shell `TMOUT`, or a policy in a jump host/session manager.

### Mandatory Pre-Reload Validation Workflow
```bash
# 1. Validate the merged config syntax (-t) and dump the EFFECTIVE settings (-T):
sudo sshd -t && echo "syntax OK"
sudo sshd -T | grep -Ei "permitrootlogin|passwordauthentication|kbdinteractiveauthentication|allowgroups|port "

# 2. Apply. Keep your existing SSH session OPEN and test a NEW connection from a second terminal:
sudo systemctl reload sshd          # RHEL     |     sudo systemctl reload ssh      # Ubuntu (ssh.service)
ssh -o PreferredAuthentications=publickey deploy@SERVER      # second terminal: still works?
```
- `reload` re-reads the configuration without dropping existing sessions; `restart` also keeps established sessions (they are separate processes) but is not needed for most changes.
- **Use `Match` blocks** for exceptions, for example allow a password login only from the management network:
```sshdconfig
Match Address 10.0.0.0/8
    PasswordAuthentication yes
Match User sftpuser
    ForceCommand internal-sftp
    ChrootDirectory /srv/sftp/%u
    AllowTcpForwarding no
```
- **Crypto policy (RHEL):** algorithms are set system-wide (`update-crypto-policies --show`); overriding them in `sshd_config` is unusual and can conflict with FIPS.
- **Banner and logging:** `Banner /etc/issue.net`, `LogLevel VERBOSE` (records key fingerprints used for login: useful for audits).

---

## 3. Changing the SSH Port Correctly (SELinux + Firewall + Ubuntu socket activation)

Changing `Port` is a classic exam task. Do it in this order, with your current session still open:

```bash
# 1. RHEL: tell SELinux that sshd may bind the new port (otherwise sshd fails to start/reload with 'Permission denied')
sudo semanage port -a -t ssh_port_t -p tcp 2222        # package: policycoreutils-python-utils
sudo semanage port -l | grep ssh_port_t                # confirm: ssh_port_t  tcp  2222, 22
# 2. Open the new port in the firewall BEFORE restarting
sudo firewall-cmd --permanent --add-port=2222/tcp && sudo firewall-cmd --reload      # RHEL (firewalld)
sudo ufw allow 2222/tcp                                                              # Ubuntu (ufw)
# 3. Set the port (keep 22 in addition to 2222 until the new one is verified)
echo -e 'Port 22\nPort 2222' | sudo tee /etc/ssh/sshd_config.d/05-port.conf
sudo sshd -t && sudo systemctl restart sshd            # RHEL    (Ubuntu: see the socket note below)
ss -tlnp | grep sshd                                   # listening on both?
ssh -p 2222 deploy@SERVER                              # test from a second terminal, then remove Port 22 if desired
```
> [!warning] Ubuntu 22.10 / 24.04+: `ssh.socket`
> Newer Ubuntu releases start SSH through **systemd socket activation** (`ssh.socket`). On 22.10 the listening port came only from the socket unit. From 23.04 (so on 24.04 LTS) a systemd generator copies `Port` and `ListenAddress` from `sshd_config` into the socket, but only after `sudo systemctl daemon-reload && sudo systemctl restart ssh.socket`; a plain `restart ssh` keeps the old port. Alternatively, create a drop-in with `sudo systemctl edit ssh.socket` (set `ListenStream=` empty first, then `ListenStream=2222`), run `sudo systemctl daemon-reload && sudo systemctl restart ssh.socket`. Or switch back to a classic service (`systemctl disable --now ssh.socket; systemctl enable --now ssh.service`). Check which one runs: `systemctl status ssh.socket ssh.service`.

> [!warning] Changing the port takes three changes
> A changed port needs the **SELinux** port label, the **firewall rule**, and on Ubuntu 24.04 the **socket** change. `sshd -t` does **not** detect SELinux or firewall problems. Check denials with `sudo ausearch -m avc -ts recent` and `journalctl -u sshd -b`.

---

## 4. Client `~/.ssh/config` & Bastion `ProxyJump` (`-J`)

Do **not** store private keys on a bastion/jump host, and be careful with **agent forwarding** (`ssh -A` / `ForwardAgent yes`): anyone with root on the bastion can use your forwarded agent socket while you are connected. Use **`ProxyJump` (`-J`)** instead: your laptop opens an end-to-end encrypted SSH session to the target **through** the bastion, and the bastion never sees your key or your traffic in clear text.

```sshconfig
# ~/.ssh/config   (chmod 600 ~/.ssh/config; first match wins, so put specific hosts first and 'Host *' last)
Host bastion
    HostName 203.0.113.10
    User ops
    IdentityFile ~/.ssh/id_ed25519
    ServerAliveInterval 60

# Automatically hop through 'bastion' for any private 10.0.* host
Host 10.0.*
    User deploy
    ProxyJump bastion
    IdentityFile ~/.ssh/id_ed25519
    ControlMaster auto
    ControlPath ~/.ssh/sockets/%C
    ControlPersist 10m

Host *
    AddKeysToAgent yes
    ServerAliveInterval 60
    HashKnownHosts yes
```
```bash
mkdir -p ~/.ssh/sockets && chmod 700 ~/.ssh/sockets       # directory for the multiplexing sockets
ssh 10.0.20.99                                            # goes through bastion automatically
ssh -J ops@203.0.113.10 deploy@10.0.20.99                 # same thing without a config entry
ssh -J jump1,jump2 deploy@10.0.30.5                        # several hops
scp -J bastion file.tgz deploy@10.0.20.99:/tmp/            # scp/rsync/sftp work too:  rsync -e 'ssh -J bastion' ...
ssh -G 10.0.20.99 | grep -Ei '^(user|proxyjump|hostname) ' # verify what ssh will actually do
ssh -O check 10.0.20.99 ; ssh -O exit 10.0.20.99           # inspect / close the multiplexed master connection
```
*(Bonus: `ControlMaster auto` multiplexes later `ssh`, `scp` and `rsync` commands over **one** existing connection, so repeated commands are instant.)*

> [!warning] Socket path length
> `ControlPath ~/.ssh/cm-%r@%h:%p` can exceed the **UNIX socket path length limit** (about 104-108 characters) with long hostnames and fails with "path too long". `%C` is a short hash of the connection details. Also create the socket directory and keep it private (`700`). `ProxyJump` needs OpenSSH 7.3+ (RHEL 8+ and Ubuntu 18.04+ are fine).

### 4.1 Designing a bastion (jump) host

A **bastion** is the one host reachable from outside a private network; every SSH session to the private hosts passes through it. That makes it the most attacked machine you own and the best place to log who went where. Keep it boring:

- **Nothing else runs on it**: no web server, no database, no build tools, no private keys of other systems. Minimal install, automatic security updates, rebuilt from code rather than patched by hand.
- **Small exposure**: port 22 open only to known source ranges (office, VPN egress) in the cloud security group *and* the host firewall; everything behind it accepts SSH **only from the bastion**.
- **Strong login**: keys or SSH certificates only, plus MFA for people (Section A2); no shared accounts.
- **Jump-only accounts**: most users need to pass *through* the bastion, not log in to it:

```sshconfig
# /etc/ssh/sshd_config.d/20-bastion.conf on the bastion
# ProxyJump opens a forwarding channel (like ssh -W), so forwarding must stay on for these users,
# but they get no shell, no agent and no X11, and may only reach port 22 on internal hosts.
Match Group jumpusers
    AllowTcpForwarding yes
    PermitOpen *:22
    AllowAgentForwarding no
    X11Forwarding no
    PermitTTY no
    ForceCommand /usr/sbin/nologin
```

```bash
sudo sshd -t && sudo systemctl reload sshd                          # validate, then reload (RHEL: sshd; Ubuntu: ssh)
ssh -J alice@bastion alice@10.0.20.99                               # works: a forwarding channel through the bastion
ssh alice@bastion                                                   # refused: "This account is currently not available."
```
Tested with two local `sshd` instances (OpenSSH 9.6) using exactly this `Match` block:
```text
$ ssh -J alice@bastion alice@target 'echo reached target as $(whoami)'
reached target as alice
$ ssh alice@bastion id
This account is currently not available.
$ ssh -o ProxyCommand='ssh -W %h:2222 alice@bastion' alice@target     # a port other than 22
stdio forwarding failed
```
- **Logging and audit**: ship `/var/log/secure` (`auth.log` on Ubuntu) and the journal off the host; RHEL can record full sessions with **`tlog`** (configured through SSSD session recording) for the few accounts that get a shell; alert on logins outside working hours (see [[Authentication Logs]]).

> [!warning] Never forward your agent to a bastion
> With `ssh -A`, root on the bastion can use your agent to log in anywhere your key works, for as long as you are connected. `ProxyJump` needs no agent on the bastion. If a tool insists on agent forwarding, use a separate key for that purpose, confirmed per use (`ssh-add -c`).

### 4.2 Do you still need a bastion? Modern alternatives

Bastions are still common, especially in regulated and on-premises networks, and you will maintain them. New setups often replace the open port 22 with an **identity-aware** path instead:

| Approach | How it works | Typical use |
| :--- | :--- | :--- |
| **Bastion + `ProxyJump`** (above) | One hardened SSH host, port 22 open to known ranges | On-premises, simple cloud setups, anywhere without extra tooling |
| **Mesh VPN + normal SSH** (Tailscale, Headscale, NetBird) | Every admin laptop and server joins an encrypted WireGuard mesh; SSH is reachable only over it, port 22 closed to the internet | Small and medium teams, mixed cloud and home labs ([[VPN & Overlay Networking]], Section 2.6) |
| **Tailscale SSH** | The mesh agent itself authenticates SSH by identity and policy; no `authorized_keys` to manage | Teams already on Tailscale |
| **Cloud session managers** (AWS Systems Manager Session Manager, EC2 Instance Connect Endpoint, Google Cloud IAP TCP forwarding, Azure Bastion) | Access through the provider's API with IAM, sessions logged; no inbound port at all for SSM | Cloud fleets ([[Cloud Basics]]) |
| **Access proxies** (Teleport, HashiCorp Boundary, Cloudflare Access) | Single sign-on, short-lived certificates, per-session approval and recording | Larger organisations, compliance requirements |

What they share is the modern principle: **access follows identity** (SSO, MFA, short-lived credentials, recorded sessions), not "whoever can reach port 22 with a key". Whatever you use, private hosts accept SSH only from that one path.

---

## 5. SSH Port Forwarding & Tunneling (`-L`, `-R`, `-D`)

The bastion (or the server you SSH to) must allow it (`AllowTcpForwarding yes`, optionally limited with `PermitOpen host:port`). Remember **who connects to what, from where**: the destination address of `-L` is resolved **by the SSH server**, not by your laptop.

### 1. Local port forwarding (`-L`: reach a private remote DB/UI from your laptop)
Binds `127.0.0.1:5433` on **your workstation** and forwards the traffic through `bastion` to the private PostgreSQL at `10.0.20.99:5432`:
```bash
ssh -N -L 127.0.0.1:5433:10.0.20.99:5432 bastion
# In another terminal on your laptop:
psql -h 127.0.0.1 -p 5433 -U appuser orders_db
```
Format: `-L [bind_address:]local_port:destination_host:destination_port`. Use `localhost` as the destination when the service listens only on the server's own loopback (very common for dashboards): `-L 8080:127.0.0.1:8080 server`.

### 2. Remote port forwarding (`-R`: expose a local dev service to the remote side)
Binds port `9000` on the **remote server** and tunnels connections back to `localhost:3000` on your workstation:
```bash
ssh -N -R 9000:127.0.0.1:3000 bastion
```
By default the remote port listens on the server's **loopback only**. To make it reachable from other machines, the server needs **`GatewayPorts yes`** (or `clientspecified`) in `sshd_config`, which is a **security decision** (anyone who can reach that port reaches your laptop's service). Treat `-R` as opening a hole **into** your own machine.

### 3. Dynamic SOCKS5 proxy (`-D`: send browser or CLI traffic through the private network)
Opens a local SOCKS5 proxy on `127.0.0.1:1080` to reach internal web consoles (Prometheus, ArgoCD, Grafana) without public exposure:
```bash
ssh -N -D 127.0.0.1:1080 bastion
curl --socks5-hostname 127.0.0.1:1080 http://prometheus.internal:9090       # --socks5-hostname: let the BASTION resolve the name
# Browser: set a SOCKS5 proxy 127.0.0.1:1080 and enable "proxy DNS when using SOCKS"
```
**Useful tunnel flags:** `-N` no remote command; `-f` go to background after authentication; `-o ExitOnForwardFailure=yes` fail at once if the local port is already in use; `-o ServerAliveInterval=30` keep NAT/firewall state alive; `-g` allow other machines to use your local forward (avoid unless you mean it).
```bash
ssh -f -N -o ExitOnForwardFailure=yes -L 5433:10.0.20.99:5432 bastion      # background tunnel
ss -tlnp | grep 5433                                                         # confirm the local listener
pkill -f 'ssh -f -N .* -L 5433'                                              # stop it (or use a ControlMaster: ssh -O exit)
```
**Make a tunnel permanent** (for a service, not for a human): use a **systemd unit** with `Restart=always` and `ExecStart=/usr/bin/ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L ...` (or `autossh`), with a **dedicated key** restricted in `authorized_keys` (`restrict,port-forwarding,permitopen="10.0.20.99:5432"`).

---

## 6. Troubleshooting SSH Failures

| Symptom | Likely cause | Check / fix |
| :--- | :--- | :--- |
| `Connection refused` | `sshd` not running or not on this port | `systemctl status sshd`, `ss -tlnp \| grep sshd`, port number (`-p`) |
| `Connection timed out` | Firewall, security group, wrong IP/route | `nc -zv -w 3 HOST 22`, firewall rules, cloud security group ([[Network Troubleshooting]]) |
| `Permission denied (publickey)` | Wrong key/user, bad permissions, SELinux label, key not in `authorized_keys`, `AllowUsers/AllowGroups` | `ssh -vvv`, server log (below), permissions and `restorecon -Rv ~/.ssh` |
| `Permission denied (publickey,password)` after hardening | You disabled passwords but the key is not accepted | Console access; check key and permissions |
| `Too many authentication failures` | The agent offers many keys; the server counts them | `ssh -o IdentitiesOnly=yes -i KEY host` (and `IdentitiesOnly yes` in config) |
| `REMOTE HOST IDENTIFICATION HAS CHANGED` | Rebuilt server, reused IP, or MITM | Verify, then `ssh-keygen -R host` |
| `sshd` fails after `Port` change on RHEL | SELinux label or firewall | `semanage port -a -t ssh_port_t`, `ausearch -m avc` |
| Slow login (10-30 s) | Reverse DNS / GSSAPI lookups | `UseDNS no` (server), `GSSAPIAuthentication no` (client) |
| `Bad owner or permissions on ~/.ssh/config` | Config writable by others | `chmod 600 ~/.ssh/config` |
| `channel N: open failed: administratively prohibited` | `AllowTcpForwarding no` or `PermitOpen` on the jump host | Adjust the server policy |
| Locked out after `AllowGroups` | Your user is not in the group | Console; fix group or the setting |

**Diagnosis workflow:**
```bash
ssh -vvv deploy@HOST                       # client side: which keys are offered, accepted or rejected, which step fails
sudo journalctl -u sshd -e --no-pager      # RHEL   (Ubuntu: -u ssh)
sudo tail -f /var/log/secure               # RHEL     |    sudo tail -f /var/log/auth.log     # Ubuntu
sudo /usr/sbin/sshd -d -p 2200             # run a debug sshd on a spare port, then:  ssh -p 2200 ...   (server-side view)
```
The server log tells you the **real** reason, for example `Authentication refused: bad ownership or modes for directory /home/deploy`. More in [[Authentication Logs]].

---

## 7. RHEL vs. Ubuntu Quick Reference

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| Package / service | `openssh-server`, `sshd.service` | `openssh-server`, `ssh.service` (alias `sshd`); **`ssh.socket`** on 24.04+ |
| Auth log | `/var/log/secure`, `journalctl -u sshd` | `/var/log/auth.log`, `journalctl -u ssh` |
| Default firewall | `firewalld`: `--add-service=ssh` or `--add-port` | `ufw allow OpenSSH` / `ufw allow 2222/tcp` |
| MAC (access control) | **SELinux**: `ssh_port_t`, `ssh_home_t`, `restorecon` | **AppArmor** (no per-port labelling for sshd) |
| Drop-ins | `/etc/ssh/sshd_config.d/` (`50-redhat.conf` includes crypto policy) | `/etc/ssh/sshd_config.d/` (`50-cloud-init.conf` on cloud images) |
| Root login default | `PermitRootLogin` often `prohibit-password` (check images) | `prohibit-password` |
| Crypto settings | System-wide **crypto policies** | OpenSSH defaults (update with the package) |
| Create users + keys | `useradd`, `ssh-copy-id`, `cloud-init` | same; Ubuntu cloud images use the `ubuntu` user and a key from metadata |
| Reload | `systemctl reload sshd` | `systemctl reload ssh` |

---

## 8. What You Will Stumble Upon at Work (Real-World Traps)

1. **Locking yourself out** with `PasswordAuthentication no` before a key works, or with `AllowGroups`/`AllowUsers`. Keep a second session open and test from a new terminal; cloud consoles and rescue modes are the fallback.
2. **Cloud images:** `cloud-init` writes keys from instance metadata and may add `50-cloud-init.conf` (password login enabled). Re-check `sshd -T` after provisioning.
3. **Rebuilt servers, same IP:** `REMOTE HOST IDENTIFICATION HAS CHANGED` for everyone. Pre-distribute host keys or use **SSH host certificates** in larger fleets (Advanced).
4. **Shared accounts and shared keys:** impossible to audit or revoke. Use personal accounts, `sudo`, and per-person keys or short-lived certificates.
5. **Ex-employee keys left in `authorized_keys`:** audit them (`ssh-keygen -lf` on each line) and manage them centrally (Ansible, FreeIPA/SSSD `sss_ssh_authorizedkeys`, cloud IAM, SSH CA).
6. **Bastion hygiene:** use `ProxyJump`, not agent forwarding or stored keys; log every session (`LogLevel VERBOSE`, session recording tools); consider managed access (cloud SSM Session Manager, Teleport, Boundary) that removes inbound SSH altogether.
7. **Tunnels as a security bypass:** `-R` and `-D` can create paths around firewalls. Control with `AllowTcpForwarding`, `PermitOpen`, `GatewayPorts no`, `PermitTunnel no`; monitor unusual long-lived sessions.
8. **Idle sessions dropped by NAT/firewalls:** `ServerAliveInterval 60` on the client keeps the connection alive; combine with `tmux`/`screen` so long jobs survive a disconnect (see [[Standard Streams, Pipes & tee]] for backgrounding concepts).
9. **Brute-force noise in logs:** thousands of `Failed password` and `Invalid user` lines. Disable passwords, restrict source IPs, use `fail2ban`, and do not rely on moving the port (it hides noise only).
10. **`StrictModes` and home directories on NFS/with odd ownership** break key login; check numeric UIDs and permissions.
11. **SELinux contexts after restoring backups** (RHEL): files restored with the wrong label break key login; run `restorecon -Rv /home`.
12. **Automation (Ansible, CI):** dedicated non-interactive keys with `restrict` and `command=` limits; stored in a secrets manager, not in repositories.
13. **Version differences:** `KbdInteractiveAuthentication` vs `ChallengeResponseAuthentication`, DSA/old RSA removal, `ssh-rsa` signatures disabled by default in OpenSSH 8.8+ (old appliances need `PubkeyAcceptedAlgorithms +ssh-rsa` or a key upgrade).
14. **Changing ports is not security:** useful for noise, harmless to scanners that scan all ports.
15. **Root login "needed" by a tool:** use `sudo` with a service account, or `PermitRootLogin prohibit-password` plus `from=` and `command=` restrictions.

---

## 9. Legacy vs. Modern Patterns

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| Password logins, shared `root` | Key-based login, personal accounts + `sudo` | Auditing, revocation |
| RSA 2048 / DSA keys | **Ed25519** (or RSA 3072+); FIDO2 `-sk` keys | Stronger, faster |
| Agent forwarding to bastions (`-A`) | **`ProxyJump` (`-J`)** | Bastion never sees your agent or traffic |
| `ssh -o ProxyCommand="ssh -W %h:%p bastion"` | `ProxyJump bastion` | Same result, shorter |
| Long-lived keys everywhere | **SSH certificates** with short lifetimes (OpenSSH CA, Vault, Teleport, cloud SSH) | Revocation by expiry |
| Hand-edited `sshd_config` on each host | Drop-ins in `sshd_config.d/` deployed by Ansible/cloud-init | Repeatable and diffable |
| Open port 22 to the Internet | VPN/zero-trust, bastion with allow-listed IPs, **SSM Session Manager**, Tailscale SSH | Smaller attack surface ([[VPN & Overlay Networking]]) |
| `scp` for everything | `rsync -e ssh`, `sftp`, and for scripts `scp -O` awareness (new `scp` uses SFTP protocol in OpenSSH 9.0+) | Reliable resumable transfers ([[HTTP Clients & File Transfers\|HTTP Clients & File Transfers (curl, wget, rsync, scp)]]) |
| Manual `authorized_keys` management | `AuthorizedKeysCommand` (LDAP/SSSD/IAM), config management | Central control |
| Telnet/FTP | SSH/SFTP only | Plaintext protocols are unacceptable |
| `fail2ban` only | MFA (`AuthenticationMethods publickey,keyboard-interactive`), hardware keys, rate limiting | Defence in depth |

---

## 10. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Changing `sshd_config` and closing the only session.** Always test from a **second** terminal.
> 2. **Disabling `PasswordAuthentication` before proving key login works.**
> 3. **Wrong permissions** on `~/.ssh`, `authorized_keys` or the private key (and forgetting `restorecon` on RHEL).
> 4. **Copying the private key (or `.pub` mistakes):** only the `.pub` file goes to servers.
> 5. **Editing the wrong file:** a vendor drop-in (`50-*.conf`) or the main file overrides your setting; confirm with `sshd -T`.
> 6. **Changing `Port` without SELinux (`semanage`) and firewall steps**, or ignoring `ssh.socket` on Ubuntu 24.04.
> 7. **Using `-A` agent forwarding to bastions** instead of `-J`.
> 8. **Confusing `-L` and `-R`** (direction), or forgetting the destination is resolved on the **server**.
> 9. **Binding tunnels to `0.0.0.0` / `-g`** and exposing a database to the whole network.
> 10. **Ignoring host key warnings** by blindly deleting `known_hosts` or using `StrictHostKeyChecking no` in production.
> 11. **No passphrase on personal keys.**
> 12. **Leaving old keys in `authorized_keys` forever.**

---

## 11. Hands-On Certification Checklist

- [ ] Generate an `ed25519` key pair with a passphrase, copy it with `ssh-copy-id`, and verify `0700`/`0600` modes; on RHEL also confirm `restorecon -Rv ~/.ssh` leaves nothing to fix
- [ ] Log in with the key only (`-o PasswordAuthentication=no`), then break the permissions on purpose (`chmod 777 ~/.ssh`), observe the failure and find the reason in `/var/log/secure` or `auth.log`
- [ ] Harden `/etc/ssh/sshd_config.d/10-hardening.conf` (`PermitRootLogin no`, `PasswordAuthentication no`), validate with `sudo sshd -t`, check `sudo sshd -T`, reload, and test a **new** connection
- [ ] Change the SSH port to 2222 on RHEL (`semanage port`, `firewall-cmd`) and on Ubuntu (ufw, plus `ssh.socket` if applicable); connect with `ssh -p 2222`
- [ ] Use `ssh-agent`/`ssh-add -l`; add `AddKeysToAgent yes` to the config
- [ ] Configure a `ProxyJump` alias in `~/.ssh/config`, connect to a private VM through a bastion, and verify with `ssh -G`
- [ ] Test a Local Port Forward (`ssh -N -L ...`) to a loopback-only service (`127.0.0.1`) on a remote host
- [ ] Create a `-D` SOCKS proxy and use it with `curl --socks5-hostname`
- [ ] Create a `-R` tunnel and show that, by default, the remote port listens on loopback only
- [ ] Trigger and resolve a host-key change warning (`ssh-keygen -R`) after regenerating a lab server's host keys
- [ ] Use `ssh -vvv`, `sshd -T` and the server log to diagnose a deliberately broken setup
- [ ] Restrict a key in `authorized_keys` with `from=`, `restrict` and a forced `command=`
- [ ] Build a bastion in two VMs: apply the `Match Group jumpusers` block from Section 4.1, prove `ssh -J` reaches the private host while a shell on the bastion is refused, and that only port 22 can be reached through it

---

## 12. Self-Check Questions

> [!question]- 1. Which file holds the public keys allowed to log in, and what permissions are required?
> `~/.ssh/authorized_keys`, mode `600` (not writable by group/others), inside `~/.ssh` (`700`), under a home directory that is not group/world writable.

> [!question]- 2. Why does `sshd` silently ignore `authorized_keys` sometimes?
> `StrictModes`: wrong ownership or group/world-writable home, `~/.ssh` or the file (and on RHEL a wrong SELinux label).

> [!question]- 3. How do you check the effective `sshd` settings and test a config safely?
> `sudo sshd -t` (syntax) and `sudo sshd -T` (effective values), then reload and test a **new** connection with the old session still open.

> [!question]- 4. Which setting wins when a drop-in and the main file both set an option?
> The first one read (first match wins). With the `Include` at the top, the drop-in that sorts first alphabetically wins; confirm with `sshd -T`.

> [!question]- 5. What three things are needed to move `sshd` to port 2222 on RHEL?
> `semanage port -a -t ssh_port_t -p tcp 2222`, a firewall rule for 2222/tcp, and `Port 2222` in the configuration (then restart `sshd`).

> [!question]- 6. Why is `ProxyJump` better than agent forwarding for bastions?
> The bastion only relays an encrypted connection; it never receives your agent socket, so root on the bastion cannot use your keys.

> [!question]- 7. What does `ssh -N -L 127.0.0.1:5433:10.0.20.99:5432 bastion` do?
> Listens on your laptop's port 5433 and forwards each connection through `bastion` to `10.0.20.99:5432`.

> [!question]- 8. Where does a `-R 9000:127.0.0.1:3000` listener bind on the server by default, and what changes that?
> The server's loopback only; `GatewayPorts yes` (or `clientspecified`) on the server changes it.

> [!question]- 9. `ssh` says `REMOTE HOST IDENTIFICATION HAS CHANGED`. What do you do?
> Verify why (rebuilt server or attack) using the real fingerprint; then remove the old entry with `ssh-keygen -R HOST` and accept the new key.

> [!question]- 10. Why might you see `Too many authentication failures`?
> The agent offers many keys before the right one; use `IdentitiesOnly yes` and `-i KEY`.

> [!question]- 11. Where do you find the real reason for a rejected login?
> The server log: `/var/log/secure` (RHEL) or `/var/log/auth.log` (Ubuntu) / `journalctl -u sshd|ssh`, plus `ssh -vvv` on the client.

> [!question]- 12. Why must `AllowTcpForwarding` stay on for users who only jump through a bastion, and what still stops them using it as a shell?
> `ProxyJump` opens a forwarding channel (the same as `ssh -W`), so forwarding is required. `ForceCommand /usr/sbin/nologin` and `PermitTTY no` refuse any shell or command, and `PermitOpen *:22` limits forwarding to SSH ports on internal hosts.

> [!question]- 13. Name three ways to reach private servers without exposing port 22 on a bastion.
> A mesh VPN (Tailscale, Headscale, NetBird) with SSH only over it; a cloud session manager (AWS SSM Session Manager, EC2 Instance Connect Endpoint, Google IAP, Azure Bastion); an identity-aware access proxy (Teleport, Boundary, Cloudflare Access) with short-lived certificates.

---

## 13. Advanced (Read After You're Comfortable With Sections 1-12)

> [!info] This section is optional for now
> Certificates, MFA, central key management and tunnels as a service.

### A1. SSH certificates (short-lived access at scale)
```bash
# On the CA machine: create a CA key, then sign a user's public key valid for 8 hours for the principal 'alice'
ssh-keygen -t ed25519 -f ssh_user_ca
ssh-keygen -s ssh_user_ca -I alice@example -n alice -V +8h ~/.ssh/id_ed25519.pub     # produces id_ed25519-cert.pub
# On servers: trust the CA instead of listing every key
echo 'TrustedUserCAKeys /etc/ssh/ssh_user_ca.pub' | sudo tee /etc/ssh/sshd_config.d/20-ca.conf
```
Host certificates (`ssh-keygen -s host_ca -h ...` plus `@cert-authority` in `known_hosts`) remove the host-key warning problem. Tools: HashiCorp Vault SSH, Teleport, Smallstep, cloud-native equivalents.

### A2. MFA and combined authentication
`AuthenticationMethods publickey,keyboard-interactive` with PAM and TOTP (`google-authenticator`), or FIDO2 keys with `ssh-keygen -t ed25519-sk` (`no-touch-required` only when you accept the risk).

### A3. Central key and user management
`AuthorizedKeysCommand /usr/bin/sss_ssh_authorizedkeys` (FreeIPA/SSSD/AD), LDAP, or cloud IAM. Combine with centralized `sudo` and group-based `AllowGroups` ([[08 - User Management]]).

### A4. File transfer and the SFTP subsystem
`sftp`, `scp` (OpenSSH 9.0+ uses the SFTP protocol under the hood), `rsync -e ssh`; chrooted SFTP with `ForceCommand internal-sftp` and `ChrootDirectory` (the chroot directory must be root-owned and not writable by the user). See [[HTTP Clients & File Transfers|HTTP Clients & File Transfers (curl, wget, rsync, scp)]].

### A5. Tunnel and TUN/TAP VPN (`-w`) and `sshuttle`
`PermitTunnel yes` enables layer-3 VPN-like tunnels with `ssh -w`; `sshuttle` offers a poor-man's VPN over SSH. For production use a real VPN ([[VPN & Overlay Networking]]).

### A6. Auditing and detection
Review `/var/log/secure|auth.log` for `Accepted`, `Failed`, `Invalid user`; use `last`, `lastb`, `who -a`; `LogLevel VERBOSE` shows the key fingerprint used; forward logs to a central system ([[Centralized Logging]]). Alert on logins from new IPs, root attempts and unusual forwarding.

### A7. Hardening reference points
Disable unused features (`X11Forwarding no`, `AllowAgentForwarding no`, `PermitTunnel no`), lower `MaxStartups`, keep OpenSSH 9.8+'s `PerSourcePenalties` on (the default; exempt big NAT ranges with `PerSourcePenaltyExemptList`), use `AllowUsers`/`AllowGroups`, restrict by source network (firewall plus `Match Address`), keep OpenSSH patched, and benchmark with CIS/STIG profiles (`oscap` on RHEL).

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| New key | `ssh-keygen -t ed25519 -C "comment"` |
| Deploy key | `ssh-copy-id -i ~/.ssh/id_ed25519.pub user@host` |
| Fix labels (RHEL) | `restorecon -Rv ~/.ssh` |
| Agent | `eval "$(ssh-agent -s)"` · `ssh-add -t 8h KEY` · `ssh-add -l` |
| Verify server config | `sudo sshd -t` · `sudo sshd -T` |
| Reload | `sudo systemctl reload sshd` (RHEL) · `sudo systemctl reload ssh` (Ubuntu) |
| Change port (RHEL) | `semanage port -a -t ssh_port_t -p tcp N` + `firewall-cmd --add-port=N/tcp --permanent` |
| Effective client config | `ssh -G host` |
| Debug client / server | `ssh -vvv user@host` · `journalctl -u sshd` · `/var/log/secure` / `/var/log/auth.log` |
| Jump host | `ssh -J bastion user@target` · `ProxyJump bastion` in config |
| Local forward | `ssh -N -L [127.0.0.1:]LPORT:DEST:DPORT host` |
| Remote forward | `ssh -N -R RPORT:127.0.0.1:LPORT host` |
| SOCKS proxy | `ssh -N -D 127.0.0.1:1080 host` |
| Background tunnel | `ssh -f -N -o ExitOnForwardFailure=yes -L ... host` |
| Multiplexing | `ControlMaster auto`, `ControlPath ~/.ssh/sockets/%C`, `ControlPersist 10m` · `ssh -O check/exit host` |
| Remove old host key | `ssh-keygen -R host` |
| Show key fingerprint | `ssh-keygen -lf KEY.pub` |

---

## Connections
- **Parent:** [[13 - Networking]]
- **Sibling Sub-Nodes:** [[Network Configuration]], [[Firewall & Packet Filtering|Firewall & Packet Filtering (UFW, firewalld, nftables, iptables)]], [[DNS & Name Resolution]], [[Network Diagnostics & Packet Capture]], [[VPN & Overlay Networking]], [[HTTP Clients & File Transfers|HTTP Clients & File Transfers (curl, wget, rsync, scp)]]
- **Related Spine Notes:** [[Authentication Logs]], [[08 - User Management]], [[06 - Server Review]]
