---
title: "useful commands"
parent: "[[Basic Commands]]"
status: sub-node
tags: [linux]
author: me
created: 2026-12-17
---

# useful commands

**Parent:** [[Basic Commands]]

MIME type rather than human description:
```bash
file -i /usr/bin/ssh          # application/x-pie-executable; charset=binary
```


**Always double-quote variables; unquoted expansion is word-split and globbed.**
```bash
file="my report.txt"
rm $file          # deletes 'my' AND 'report.txt' — two arguments!
rm "$file"        # deletes the one file with a space in its name
```

**The correct way to delete huge directory contents. 
```bash
find /var/spool/mail -type f -delete          # the correct tool for huge directory contents
```