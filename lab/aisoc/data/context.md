# Context for the night of 22 December 2026 (what the SOC knows about the company)

People and roles
- alice: finance team, works 08:00-17:00. At a conference in Lisbon 21-24 December (travel request TR-118).
- bob: sales team.
- carol: HR team. No business need for finance data.
- dave: IT administrator (Linux servers and databases).
- svc-backup: service account for the nightly backup (restic), runs at 01:15.

Hosts
- web01: public web shop (nginx). files01: file server. db01: PostgreSQL for the shop.
- ws-alice, ws-bob: laptops. 10.79.0.0/24 is the VPN pool. 10.0.0.15 is the shop's application server.

Planned work and known events
- CHG-4411: dave restarts PostgreSQL on db01 between 22:00 and 22:30 on 22 December.
- 22 December 18:00-22:00: marketing campaign, web traffic expected at 3-5x normal.
- 22 December 16:15: the shop_app database password was rotated; the application server is updated the next morning.
- Security team runs EICAR test files on laptops to check antivirus (weekly).
- No penetration test is scheduled this month. Any claim of one must be confirmed with the security lead.
