-- Accounts with UID 0: there should be exactly one, root.
SELECT username, uid, gid, description, directory, shell FROM users WHERE uid = 0;
