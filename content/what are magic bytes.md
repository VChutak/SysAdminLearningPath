---
title: "what are magic bytes"
parent: "[[Basic Commands]]"
status: sub-node
tags: [linux]
author: me
created: 2026-12-19
---

# what are magic bytes

**Parent:** [[Basic Commands]]

---
title: Magic Bytes & File Signatures
tags:
  - linux
  - sysadmin
  - troubleshooting
  - security
aliases:
  - Magic Numbers
  - File Signatures
created: 2026-12-19
---

# Magic Bytes & File Signatures

**Magic bytes** (also called **file signatures**) are a short sequence of bytes at the very beginning (and occasionally the end) of a file that identify its true format. 

Unlike Windows, which relies heavily on file extensions (e.g., `.exe`, `.jpg`), Linux tools like `file` read these initial bytes against a compiled database (`/usr/share/misc/magic`) to determine what a file actually is.

> [!tip] Why Extensions Lie
> File extensions are just part of a filename string—anyone can rename `malware.sh` to `report.pdf`. Magic bytes reveal the underlying binary structure regardless of what the file is named.

---

## Common Magic Byte Signatures

| File Format | Hex Signature | ASCII Preview | Notes |
| :--- | :--- | :--- | :--- |
| **Gzip (`.gz`)** | `1F 8B` | *(Non-printable)* | Standard gzip compressed archive |
| **PNG Image** | `89 50 4E 47 0D 0A 1A 0A` | `.PNG....` | Includes line-ending checks |
| **JPEG Image** | `FF D8 FF` | `ÿØÿ` | Starts with Start of Image (`FF D8`) |
| **PDF Document** | `25 50 44 46 2D` | `%PDF-` | Usually followed by version (`1.7`) |
| **ZIP / JAR / DOCX** | `50 4B 03 04` | `PK..` | Named after creator Phil Katz |
| **Linux ELF Binary** | `7F 45 4C 46` | `.ELF` | Compiled Linux executables/libraries |
| **HTML Document** | `3C 21 44 4F 43` | `<!DOC` | `<!DOCTYPE html>` |

---

## SysAdmin Use Cases

### 1. Catching Silent `curl` / `wget` Failures
If a remote server returns an HTTP `404` or `500` HTML error page without failing the connection, `curl -O` will still save the HTML body under the requested filename:

```bash
# Downloads an HTML error page saved as a tarball
curl -O [https://example.com/backup.tar.gz](https://example.com/backup.tar.gz)

# Inspect true type before running tar
file backup.tar.gz
# Output: backup.tar.gz: HTML document, ASCII text
