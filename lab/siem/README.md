# SIEM and detection engineering lab

A one-node SIEM for the Security track's S05 spine: OpenSearch and OpenSearch
Dashboards in Docker, loaded with real Windows logs recorded while attack tools
ran in a small lab domain (the OTRF Security Datasets project, MIT licence).
You write Sigma rules, run them against the data, test them offline, measure
your ATT&CK coverage and score hosts by risk. Nothing leaves your computer
except the downloads.

You need Docker, `jq`, `curl`, `unzip`, Python 3 and about 3 GB of free memory.

    docker compose up -d       # OpenSearch on 127.0.0.1:9200, Dashboards on 127.0.0.1:5601
    ./get-data.sh              # download 11 recordings, normalise to data/events.ndjson
    ./load.sh                  # index template + bulk load into logs-windows
    ./q.sh 'source=logs-windows | stats count() by Channel'   # PPL queries

    python3 -m venv ~/venvs/sigma && . ~/venvs/sigma/bin/activate
    pip install sigma-cli pysigma-backend-opensearch pysigma-backend-splunk \
                pysigma-backend-sqlite pysigma-pipeline-sysmon pysigma-pipeline-windows

    sigma check rules/         # validate the rules (downloads ATT&CK data once)
    ./detect.sh                # run every rule against the SIEM, hits per recording
    python3 test_rules.py      # unit tests: tests/<rule>/match and nomatch, no SIEM needed
    curl -sSfLo data/attack.json https://raw.githubusercontent.com/mitre-attack/attack-stix-data/master/enterprise-attack/enterprise-attack.json
    python3 coverage.py data/attack.json   # coverage per tactic + coverage-layer.json
    python3 risk.py            # risk-based alerting: hosts, not single hits

| File | What it is |
| --- | --- |
| `compose.yaml` | OpenSearch 3 and Dashboards, security plugin off, localhost only |
| `get-data.sh`, `normalize.py` | download, parse and normalise (ECS fields, one timestamp, one channel spelling) |
| `load.sh` | index template (keywords with a lowercase normalizer) and bulk loading |
| `q.sh` | run a PPL query, print a table |
| `rules/` | ten Sigma rules |
| `correlations/` | a Sigma temporal correlation rule |
| `tests/` | real and hand-written events each rule must or must not match |
| `detect.sh`, `test_rules.py`, `coverage.py`, `risk.py` | the detection-engineering tools |

The security plugin is switched off so the lab needs no certificates. It only
listens on 127.0.0.1; never run this configuration on a network. Stop it with
`docker compose down` (add `-v` to delete the data volume).
