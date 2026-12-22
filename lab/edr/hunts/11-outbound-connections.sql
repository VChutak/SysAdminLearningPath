-- Processes with open connections to addresses outside this machine.
SELECT p.pid, p.name, p.cmdline, s.remote_address, s.remote_port, s.state
FROM process_open_sockets s JOIN processes p USING (pid)
WHERE s.remote_address NOT IN ('', '0.0.0.0', '127.0.0.1', '::', '::1') AND s.family = 2;
