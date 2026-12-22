-- /etc/ld.so.preload makes every program load a library first; it should not exist.
SELECT path, size, datetime(mtime, 'unixepoch') AS modified FROM file WHERE path = '/etc/ld.so.preload';
