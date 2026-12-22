-- Scripts every login shell runs, newest first.
SELECT path, size, datetime(mtime, 'unixepoch') AS mtime, datetime(ctime, 'unixepoch') AS ctime
FROM file WHERE path LIKE '/etc/profile.d/%' ORDER BY ctime DESC;
