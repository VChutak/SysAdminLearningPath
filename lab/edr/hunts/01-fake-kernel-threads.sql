-- Processes that look like kernel threads ([name]) but run a program from disk.
-- Real kernel threads have no executable (path is empty) and their parent is kthreadd (PID 2).
SELECT pid, parent, name, path, cmdline, on_disk
FROM processes
WHERE cmdline LIKE '[%' AND path != '';
