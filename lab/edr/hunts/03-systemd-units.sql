-- Enabled service units outside the package-managed directories, with what they run.
SELECT u.id, u.active_state, u.fragment_path, u.description
FROM systemd_units u
WHERE u.id LIKE '%.service' AND u.fragment_path LIKE '/etc/systemd/system/%' AND u.unit_file_state = 'enabled';
