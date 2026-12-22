-- SSH keys that let someone log in, per account, with the key's comment and file time.
SELECT DISTINCT u.username, k.key_file, k.comment, datetime(f.mtime, 'unixepoch') AS modified
FROM users u CROSS JOIN authorized_keys k USING (uid)
JOIN file f ON f.path = k.key_file;
