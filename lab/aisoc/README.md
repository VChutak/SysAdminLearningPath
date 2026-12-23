# aisoc: AI in the blue team, with a local model you grade

Lab for [[S12 - AI in the Blue Team]]. A small language model on your own machine
triages one night of alerts; you grade it against what experienced analysts decided,
check every claim it makes, protect the data you send it, block instructions hidden in
logs, and put a policy and a person between its proposals and any action.

Nothing leaves your machine: the model runs in a local Ollama container, and the
alerts, people and hosts are invented lab data (documentation IP ranges, example.com).

## Needs
- Docker, about 12 GB of free disk (the Ollama image is ~9 GB, the model ~2 GB), 8 GB RAM
- Python 3.10 or newer (standard library only)
- A CPU is enough: about 20 seconds an alert on 4 cores. A GPU makes it faster.

On your Fedora laptop a native install is lighter than the container:
`curl -fsSL https://ollama.com/install.sh | sh` (read it first), then
`ollama create soc-triage -f models/Modelfile` after changing its FROM line to the
full path of the .gguf file. The scripts only need the API on 127.0.0.1:11434.

## Files
| File | What it does |
|---|---|
| `get-model.sh` | downloads Llama 3.2 3B Instruct (4-bit GGUF) and checks its digest |
| `up.sh` | starts Ollama and registers the model as `soc-triage` |
| `get-attack.sh` | downloads MITRE ATT&CK v20.1 and writes `data/attack.tsv` |
| `data/alerts.jsonl`, `data/truth.csv` | 24 Wazuh-style alerts and the analysts' decisions (from `data/mkalerts.py`) |
| `data/context.md` | what the SOC knows: people, roles, planned work |
| `data/access.csv` | 30 days of file-share reads per account (from `data/mkaccess.py`) |
| `triage.py` | asks the model to triage each alert: `--naive` or guarded (default) |
| `grade.py` | scores a run: verdicts, missed escalations, evidence check, ATT&CK check |
| `attack.py` | checks ATT&CK technique IDs in any text against the catalog |
| `redact.py` | replaces people, hosts, addresses and secrets with consistent pseudonyms |
| `guard.py` | finds text aimed at an AI in attacker-controlled fields |
| `agent.py` | an investigating assistant with read-only tools and gated actions; audit log |
| `anomaly.py` | a per-account behaviour baseline (volume z-score, new hour, new folder) |

## Run
```bash
./up.sh                         # first run downloads the model
./get-attack.sh
python3 triage.py --naive       # about 8 minutes on 4 CPU cores
python3 grade.py out/naive.jsonl
python3 triage.py               # guarded: context, redaction, injection guard
python3 grade.py out/naive.jsonl out/guarded.jsonl
python3 guard.py data/alerts.jsonl
python3 redact.py data/context.md
python3 agent.py A02            # answer y or N for each proposed action
cat out/audit.jsonl
python3 anomaly.py
python3 anomaly.py --user bob
docker compose down             # add -v to delete the registered model too
```

Results differ between machines and model versions; the grading method does not.
Llama 3.2 is under the Llama 3.2 Community License (downloaded to models/LICENSE).
