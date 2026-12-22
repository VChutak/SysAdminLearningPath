-- SUID or SGID files in places where users and programs can write. osquery's suid_bin
-- table only looks in the standard program directories, and file globs skip hidden
-- directories, so this lists the writable directories and their subdirectories first.
WITH dirs AS (
  SELECT '/tmp' AS d UNION SELECT '/var/tmp' UNION SELECT '/dev/shm'
  UNION SELECT path FROM file
  WHERE directory IN ('/tmp', '/var/tmp', '/dev/shm', '/home') AND type = 'directory' AND filename NOT IN ('.', '..')
)
SELECT path, mode, uid, size, datetime(mtime, 'unixepoch') AS mtime
FROM file
WHERE directory IN (SELECT d FROM dirs) AND type = 'regular' AND (mode LIKE '4%' OR mode LIKE '2%' OR mode LIKE '6%');
