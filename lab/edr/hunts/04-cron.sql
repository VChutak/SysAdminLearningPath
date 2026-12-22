-- Every cron entry: system files, /etc/cron.d and users' crontabs.
SELECT path, minute, hour, event, command FROM crontab;
