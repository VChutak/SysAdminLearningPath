-- Processes whose program file no longer exists on disk (on_disk = 0): malware often
-- deletes itself after starting. Package upgrades cause harmless ones too (old binaries).
SELECT pid, name, path, cmdline, on_disk FROM processes WHERE on_disk = 0 AND path != '';
