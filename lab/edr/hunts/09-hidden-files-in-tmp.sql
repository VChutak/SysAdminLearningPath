-- Hidden files and directories in world-writable places (and one level inside them),
-- a favourite place to hide tools. The X11 and ICE socket directories are normal.
WITH dirs AS (
  SELECT '/tmp' AS d UNION SELECT '/var/tmp' UNION SELECT '/dev/shm'
  UNION SELECT path FROM file
  WHERE directory IN ('/tmp', '/var/tmp', '/dev/shm') AND type = 'directory' AND filename NOT IN ('.', '..')
)
SELECT path, type, mode, size, datetime(mtime, 'unixepoch') AS mtime, datetime(ctime, 'unixepoch') AS ctime
FROM file
WHERE directory IN (SELECT d FROM dirs) AND filename NOT IN ('.', '..')
  AND (filename LIKE '.%' OR directory LIKE '%/.%');
