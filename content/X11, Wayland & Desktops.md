---
title: "X11, Wayland & Desktops"
parent: "[[12 - Booting Linux]]"
status: sub-node
difficulty: easy
priority: later
aliases:
  - "X11"
  - "X Window System"
  - "Wayland"
  - "Graphical Desktops"
  - "Accessibility"
tags: [linux, x11, wayland, desktop, accessibility, lpic-1]
category: Linux Roadmap
verified: 2026-12-15
---

# X11, Wayland & Desktops

**Parent:** [[12 - Booting Linux]]

> [!info] Sub-Node Scope
> Servers usually run without a graphical desktop, but workstations, jump hosts and lab machines have one, and LPIC-1 topic 106 tests how it fits together. This note is an overview: the X11 client/server model and its configuration, Wayland (now the default on RHEL and Ubuntu), display managers and desktop environments, remote graphical access (X forwarding, VNC, RDP, SPICE, XDMCP), and the accessibility features every desktop provides.

> [!abstract] What you will be able to do after this note
> - Explain the X11 model, `DISPLAY`, and why the X *server* runs on the machine with the screen
> - Find and override Xorg configuration (`/etc/X11/xorg.conf.d/`), for example the keyboard layout
> - Tell whether a session runs on X11 or Wayland, and what Xwayland is
> - Name the common display managers and desktop environments, and switch between graphical and text boot
> - Choose a remote desktop method (X forwarding, VNC, RDP, SPICE) and know which are encrypted
> - List the accessibility tools: screen reader, magnifier, high contrast, on-screen keyboard, sticky, slow, bounce and mouse keys

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Only the boot target: *configure systems to boot into a specific target* (`graphical.target` vs `multi-user.target`) |
> | **CompTIA Linux+ (XK0-006)** | Not a separate objective in XK0-006; GUI vs CLI and display servers appear only as background |
> | **LPIC-1 (v5.0)** | **106.1** Install and configure X11; **106.2** Graphical desktops; **106.3** Accessibility |
> | **LFCS** | Not a listed competency |

---

## 1. The Pieces of a Linux Desktop

> [!model] Mental model: the display server sits with the screen, and apps are its clients
> In X11, the **server** is the program that owns the screen, keyboard and mouse, on the machine you sit at; applications are **clients** that connect to it, locally or over the network, using `DISPLAY` to find it. That is why "X server" feels backwards. In Wayland, the compositor itself is the display server and apps draw their own windows; Xwayland runs old X11 apps inside it.

```text
  applications (Firefox, terminal, file manager)
        │   X11 protocol or Wayland protocol
        ▼
  display server  ── X11: Xorg server (+ window manager + compositor)
                  ── Wayland: the compositor IS the display server (GNOME Shell/Mutter, KWin)
        │
        ▼
  kernel: DRM/KMS graphics drivers, input devices (libinput, evdev)

  around it: display manager (login screen), desktop environment (panels, settings, apps)
```

- **Display server:** owns the screen, keyboard and mouse and draws windows.
- **Window manager / compositor:** decides where windows go and how they look.
- **Desktop environment:** the complete set: panel, settings, file manager, apps (GNOME, KDE Plasma, Xfce...).
- **Display manager:** the graphical login screen, started as a systemd service (GDM, SDDM, LightDM).

## 2. X11: Client/Server, Backwards From What You Expect

In X11 the **X server** runs on the machine with the monitor, keyboard and mouse. Programs are **X clients**: they connect to the server (locally through a Unix socket in `/tmp/.X11-unix/`, or over the network) and ask it to draw. That is why a program on a remote server can show its window on your laptop: your laptop is the server.

The **`DISPLAY`** variable tells clients which server to use:

| `DISPLAY` | Means |
| :--- | :--- |
| `:0` | Display 0 on this machine (socket `/tmp/.X11-unix/X0`) |
| `:1` | A second X server on this machine |
| `localhost:10.0` | Display 10 on localhost: typical for SSH X forwarding |
| `host:0` | Display 0 on another host, over TCP port 6000 (unencrypted; rarely enabled now) |

Who may connect is controlled by:

- **`xauth`**: a secret cookie in `~/.Xauthority`; clients that present it are allowed. `xauth list` shows the cookies.
- **`xhost`**: host-based rules. `xhost` shows them, `xhost +local:` allows local users, **`xhost +` allows everyone and should never be used**.

Information tools:

```bash
echo "$DISPLAY"
xdpyinfo | head -20      # the server: version, screen size, extensions
xwininfo                 # click a window to see its ID, size and position
xrandr                   # outputs, resolutions; xrandr --output HDMI-1 --mode 1920x1080
```

### Xorg configuration

Modern Xorg detects hardware itself and normally runs without any configuration file. When you need to override something:

| Location | Purpose |
| :--- | :--- |
| `/etc/X11/xorg.conf` | Single legacy config file (usually absent) |
| `/etc/X11/xorg.conf.d/*.conf` | Drop-in snippets, read in order: the normal place for local changes |
| `/usr/share/X11/xorg.conf.d/` | Defaults shipped by packages; do not edit |
| `/var/log/Xorg.0.log` or `~/.local/share/xorg/Xorg.0.log` | Server log (`(EE)` errors, `(WW)` warnings) |
| `~/.xsession-errors` | Errors from the programs of your X session |

The file is made of `Section "Name" ... EndSection` blocks: `InputDevice`/`InputClass` (keyboard, mouse), `Device` (graphics card and driver), `Monitor`, `Screen`, `ServerLayout`, `Files`, `ServerFlags`.

The most common override is the keyboard layout. Let `localectl` write it rather than editing by hand:

```bash
localectl set-x11-keymap de         # writes /etc/X11/xorg.conf.d/00-keyboard.conf
localectl status
```

```text
# /etc/X11/xorg.conf.d/00-keyboard.conf (as generated)
Section "InputClass"
        Identifier "system-keyboard"
        MatchIsKeyboard "on"
        Option "XkbLayout" "de"
EndSection
```

For the current session only: `setxkbmap de`.

**Practice:**

- [ ] Run `localectl set-x11-keymap de`, read `/etc/X11/xorg.conf.d/00-keyboard.conf`, then set your own layout back
- [ ] Find the Xorg or Xwayland log and look for `(EE)` lines
- [ ] Check `echo $DISPLAY` and `xauth list` inside that SSH session

## 3. Wayland

Wayland is the newer display protocol. The compositor is the display server, there is no network transparency built in, and one application cannot read another's window contents or keystrokes, which closes a whole class of X11 security problems.

- **Defaults:** GNOME on RHEL 8+ and Ubuntu 22.04+ uses Wayland. **RHEL 10 no longer ships the Xorg server** at all.
- **Xwayland** is an X server running inside the Wayland session, so older X11 applications keep working.
- X11-only tools (`xdotool`, some screen recorders, `xhost`-based tricks) may not work or only see Xwayland windows.

Which one am I on?

```bash
echo "$XDG_SESSION_TYPE"                                   # wayland or x11
loginctl show-session "$XDG_SESSION_ID" -p Type
```

On distributions that still ship Xorg (Ubuntu 24.04, RHEL 9), the login screen's gear menu lets you choose an X11 ("GNOME on Xorg") or Wayland session.

**Practice:**

- [ ] On a desktop VM, check `echo $XDG_SESSION_TYPE`, then log out and choose the other session type if your distribution offers it

## 4. Display Managers, Desktop Environments and the Boot Target

| Display manager | Usually with |
| :--- | :--- |
| **GDM** | GNOME (RHEL, Fedora, Ubuntu) |
| **SDDM** | KDE Plasma |
| **LightDM** | Xfce, MATE, Cinnamon, many lightweight setups |
| (XDM) | The historic X display manager |

| Desktop environment | Notes |
| :--- | :--- |
| **GNOME** | Default on RHEL and Ubuntu; GTK toolkit |
| **KDE Plasma** | Highly configurable; Qt toolkit |
| **Xfce** | Lightweight, GTK |
| **Cinnamon**, **MATE** | Traditional layouts (Linux Mint) |

Whether a machine boots to the graphical login or a text console is the systemd default target:

```bash
systemctl get-default                        # graphical.target or multi-user.target
sudo systemctl set-default multi-user.target # text login from the next boot (servers)
sudo systemctl set-default graphical.target  # graphical login
sudo systemctl isolate multi-user.target     # switch now, stopping the desktop
systemctl status gdm                         # the display manager service
```

Installing a desktop on a minimal server:

```bash
sudo dnf groupinstall "Server with GUI"      # RHEL
sudo apt install ubuntu-desktop-minimal      # Ubuntu
```

**Practice:**

- [ ] Run `systemctl get-default`, switch to `multi-user.target` with `isolate`, then back to `graphical.target`

## 5. Remote Graphical Access

| Method | How it works | Encrypted? | Typical use |
| :--- | :--- | :--- | :--- |
| **SSH X forwarding** | `ssh -X host` sets `DISPLAY=localhost:10.0` on the server and tunnels X11 back to you | Yes (SSH) | Run one remote X11 app (`virt-manager`, a GUI installer) |
| **VNC** | Sends screen images (RFB protocol), ports 5900 + display number | No by default: tunnel it over SSH | Full remote desktop; replaced by RDP on RHEL 10 |
| **RDP** | Microsoft's protocol, port 3389; GNOME Remote Desktop, `xrdp` | Yes (TLS) | Remote desktop on RHEL 10 and Ubuntu; Windows clients built in |
| **SPICE** | Remote display protocol for virtual machines (QEMU/KVM) | Optional TLS | VM consoles in `virt-manager` / `remote-viewer` |
| **XDMCP** | A remote X server asks a display manager for a login screen, UDP 177 | **No** | Legacy thin clients; keep disabled |

X forwarding needs `X11Forwarding yes` in the server's `sshd_config` and the `xauth` program installed on the server:

```bash
ssh -X admin@server        # untrusted forwarding: limited X11 access (safer)
ssh -Y admin@server        # trusted forwarding: full access, only to hosts you trust
echo "$DISPLAY"            # localhost:10.0
xclock &                   # the window appears on your local screen
```

It only works for X11 programs; on a Wayland desktop on your side, Xwayland displays them.

**Practice:**

- [ ] Enable `X11Forwarding yes` on a lab server, install `xauth`, and run `xclock` or `xeyes` over `ssh -X`
- [ ] Connect to a VM console with SPICE (`virt-manager` or `remote-viewer`) and note the port it uses

## 6. Accessibility

Desktops include assistive technology, configured in GNOME under **Settings > Accessibility** (KDE: System Settings > Accessibility). The pieces LPIC-1 names:

| Feature | What it does |
| :--- | :--- |
| **High contrast / large text themes** | Stronger colours and bigger fonts for low vision |
| **Screen magnifier** | Enlarges part of the screen (GNOME Zoom, KMag) |
| **Screen reader** | Reads the screen aloud: **Orca** on GNOME |
| **Braille display** | Refreshable braille output; driven by **BRLTTY** (also on the text console) |
| **On-screen keyboard** | Type with a pointer or switch (GNOME's built-in, Onboard) |
| **Sticky keys** | Press modifier keys one after another instead of together (`Ctrl`, then `C`) |
| **Slow keys** | A key must be held down for a moment before it counts, ignoring accidental taps |
| **Bounce keys** | Ignores fast repeated presses of the same key (tremor) |
| **Repeat keys** | Adjust or disable key auto-repeat |
| **Mouse keys** | Move the pointer with the numeric keypad |
| **Visual alerts** | Flash the screen instead of a beep |
| **Gestures and voice control** | Pointer gestures, speech recognition where installed |

Applications expose their content to assistive tools through the **AT-SPI** accessibility bus. Accessibility settings can also be switched on at the login screen (GDM's accessibility menu), before anyone logs in.

**Practice:**

- [ ] Turn on sticky keys and the screen reader in the accessibility settings, try them, and turn them off again

---

## Self-Check Questions

> [!question]- 1. In X11, which machine runs the X server when you display a remote program on your laptop?
> Your laptop: the X server is where the screen, keyboard and mouse are; the remote program is the client.

> [!question]- 2. What does `DISPLAY=localhost:10.0` usually indicate?
> An SSH-forwarded X11 connection: the SSH daemon listens as display 10 and tunnels it back to the client.

> [!question]- 3. Where do you put a local Xorg override, and which tool writes the keyboard layout there for you?
> A file in `/etc/X11/xorg.conf.d/`; `localectl set-x11-keymap <layout>` writes `00-keyboard.conf`.

> [!question]- 4. Why is `xhost +` dangerous?
> It disables access control, so any host that can reach the X server can open windows, read the screen and capture keystrokes.

> [!question]- 5. How do you find out whether your session uses Wayland or X11?
> `echo $XDG_SESSION_TYPE` (or `loginctl show-session <id> -p Type`).

> [!question]- 6. What is Xwayland?
> An X server that runs inside a Wayland session so X11 applications still work.

> [!question]- 7. Name three display managers and the desktop each usually goes with.
> GDM (GNOME), SDDM (KDE Plasma), LightDM (Xfce and other lightweight desktops).

> [!question]- 8. How do you make a server boot to a text login instead of the desktop?
> `systemctl set-default multi-user.target`.

> [!question]- 9. Which remote desktop methods are unencrypted by default, and which does RHEL 10 use instead of VNC?
> VNC and XDMCP are unencrypted (tunnel VNC over SSH; avoid XDMCP). RHEL 10 uses RDP.

> [!question]- 10. What do sticky keys, slow keys and bounce keys each do?
> Sticky keys let modifiers be pressed one at a time; slow keys accept a key only after it is held briefly; bounce keys ignore quick repeated presses of the same key.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Session type | `echo $XDG_SESSION_TYPE` |
| Current X display | `echo $DISPLAY` |
| X server details | `xdpyinfo`; `xwininfo` (click a window) |
| Screen outputs and modes | `xrandr`; `xrandr --output HDMI-1 --mode 1920x1080` |
| X access control | `xauth list`; `xhost`; `xhost +local:` |
| Keyboard layout (persistent / session) | `localectl set-x11-keymap de`; `setxkbmap de` |
| Graphical or text boot | `systemctl get-default`; `systemctl set-default multi-user.target` |
| Display manager status | `systemctl status gdm` |
| Run a remote X app | `ssh -X user@host xclock` |
| X server log | `/var/log/Xorg.0.log`; `~/.local/share/xorg/Xorg.0.log` |

---

## Connections
- **Parent:** [[12 - Booting Linux]]
- **Sibling Sub-Nodes:** [[systemd Targets]], [[Boot Sequence & Kernel]], [[GRUB]]
- **Related Notes:** [[SSH & Tunneling]], [[Virtualization: KVM & libvirt]], [[Time, Hostname and Locale]]
