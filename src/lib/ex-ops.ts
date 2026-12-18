// Models for observability and Kubernetes widgets: Prometheus rate(),
// histogram_quantile(), pod requests/limits/QoS/HPA, and SLO error budgets.

/* ======================= PromQL ======================= */
export type Sample = { t: number; v: number };

/** A counter scraped every 15 s for 20 minutes, with a traffic spike and a restart. */
export function sampleCounter(): Sample[] {
  const out: Sample[] = [];
  let v = 1200;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t <= 1200; t += 15) {
    if (t > 0) {
      const perSec = t > 480 && t <= 660 ? 20 : 5;
      v += Math.round(perSec * 15 * (0.8 + 0.4 * rnd()));
    }
    if (t === 900) v = Math.round(5 * 15 * rnd()); // process restarted: the counter starts again near 0
    out.push({ t, v });
  }
  return out;
}

export type RateResult = { value: number | null; used: Sample[]; delta: number; resets: number; sampled: number; extrapolated: number; why: string };

/** rate() / increase() exactly as Prometheus computes them (extrapolatedRate). */
export function promRate(all: Sample[], t: number, range: number, kind: 'rate' | 'increase'): RateResult {
  const start = t - range;
  const used = all.filter((s) => s.t > start && s.t <= t);
  if (used.length < 2) return { value: null, used, delta: 0, resets: 0, sampled: 0, extrapolated: 0, why: 'Fewer than two samples in the window: no result.' };
  let delta = used[used.length - 1].v - used[0].v;
  let resets = 0;
  for (let i = 1; i < used.length; i++)
    if (used[i].v < used[i - 1].v) {
      delta += used[i - 1].v;
      resets++;
    }
  const first = used[0], last = used[used.length - 1];
  const sampled = last.t - first.t;
  const avg = sampled / (used.length - 1);
  let toStart = first.t - start;
  const toEnd = t - last.t;
  if (delta > 0 && first.v >= 0) {
    const toZero = sampled * (first.v / delta);
    if (toZero < toStart) toStart = toZero;
  }
  const thr = avg * 1.1;
  let ext = sampled;
  ext += toStart < thr ? toStart : avg / 2;
  ext += toEnd < thr ? toEnd : avg / 2;
  let value = (delta * ext) / sampled;
  if (kind === 'rate') value /= range;
  return { value, used, delta, resets, sampled, extrapolated: ext, why: '' };
}

export function promIrate(all: Sample[], t: number, range: number): RateResult {
  const used = all.filter((s) => s.t > t - range && s.t <= t);
  if (used.length < 2) return { value: null, used, delta: 0, resets: 0, sampled: 0, extrapolated: 0, why: 'Fewer than two samples in the window: no result.' };
  const a = used[used.length - 2], b = used[used.length - 1];
  const delta = b.v < a.v ? b.v : b.v - a.v;
  return { value: delta / (b.t - a.t), used: [a, b], delta, resets: b.v < a.v ? 1 : 0, sampled: b.t - a.t, extrapolated: b.t - a.t, why: '' };
}

/** histogram_quantile on cumulative buckets (upper bounds ascending, last is +Inf). */
export function histQuantile(q: number, les: number[], cum: number[]): { value: number; bucket: number; rank: number } {
  const n = les.length;
  const total = cum[n - 1];
  if (!total) return { value: NaN, bucket: -1, rank: 0 };
  let rank = q * total;
  let b = cum.findIndex((c) => c >= rank);
  if (b < 0) b = n - 1;
  if (b === n - 1) return { value: les[n - 2], bucket: b, rank };
  if (b === 0 && les[0] <= 0) return { value: les[0], bucket: 0, rank };
  const startV = b === 0 ? 0 : les[b - 1];
  const below = b === 0 ? 0 : cum[b - 1];
  const count = cum[b] - below;
  return { value: startV + (les[b] - startV) * ((rank - below) / count), bucket: b, rank };
}

/* ======================= Kubernetes resources ======================= */
export type K8sIn = { cpuReq: number | null; cpuLim: number | null; memReq: number | null; memLim: number | null; cpuUse: number; memUse: number; replicas: number; target: number };
export const NODE = { cpu: 4000, mem: 8192, otherCpu: 1500, otherMem: 3072 };

export function k8sModel(i: K8sIn) {
  const notes: string[] = [];
  let { cpuReq, memReq } = i;
  const { cpuLim, memLim } = i;
  if (cpuReq === null && cpuLim !== null) {
    cpuReq = cpuLim;
    notes.push('No CPU request was set, so Kubernetes copied the CPU limit into it.');
  }
  if (memReq === null && memLim !== null) {
    memReq = memLim;
    notes.push('No memory request was set, so Kubernetes copied the memory limit into it.');
  }
  const errors: string[] = [];
  if (cpuReq !== null && cpuLim !== null && cpuReq > cpuLim) errors.push(`spec.containers[0].resources.requests: Invalid value: "${cpuReq}m": must be less than or equal to cpu limit of ${cpuLim}m`);
  if (memReq !== null && memLim !== null && memReq > memLim) errors.push(`spec.containers[0].resources.requests: Invalid value: "${memReq}Mi": must be less than or equal to memory limit of ${memLim}Mi`);
  const none = cpuReq === null && memReq === null && cpuLim === null && memLim === null;
  const guaranteed = cpuReq !== null && memReq !== null && cpuLim !== null && memLim !== null && cpuReq === cpuLim && memReq === memLim;
  const qos = none ? 'BestEffort' : guaranteed ? 'Guaranteed' : 'Burstable';
  const qosWhy =
    qos === 'BestEffort' ? 'no requests or limits at all: first to be evicted when the node runs short of memory' : qos === 'Guaranteed' ? 'requests equal limits for both CPU and memory: last to be evicted' : 'some requests or limits are set, but not equal for both: evicted after BestEffort pods, starting with those furthest over their memory request';
  const freeCpu = NODE.cpu - NODE.otherCpu;
  const freeMem = NODE.mem - NODE.otherMem;
  const short = [(cpuReq || 0) > freeCpu && 'cpu', (memReq || 0) > freeMem && 'memory'].filter(Boolean) as string[];
  const sched = short.length ? `Pending. Event: 0/1 nodes are available: 1 Insufficient ${short.join(', 1 Insufficient ')}.` : 'Scheduled: the node has room for the requests.';
  const fit = Math.min(cpuReq ? Math.floor(freeCpu / cpuReq) : 110, memReq ? Math.floor(freeMem / memReq) : 110, 110);
  let cpuRun: string, memRun: string;
  let cpuState: 'ok' | 'throttled' = 'ok';
  let memState: 'ok' | 'over-request' | 'oom' = 'ok';
  if (cpuLim !== null && i.cpuUse > cpuLim) {
    cpuState = 'throttled';
    cpuRun = `Throttled: it wants ${i.cpuUse}m but the limit caps it at ${cpuLim}m. Requests get slower; the container is not killed.`;
  } else cpuRun = `Uses ${i.cpuUse}m${cpuReq ? ` (${Math.round((100 * i.cpuUse) / cpuReq)}% of its request)` : ''}${cpuLim === null ? '; with no limit it may use any idle CPU on the node' : ''}.`;
  if (memLim !== null && i.memUse > memLim) {
    memState = 'oom';
    memRun = `OOMKilled (exit code 137): it needed ${i.memUse}Mi, above its ${memLim}Mi limit. The kernel kills it and the kubelet restarts it; repeated kills end in CrashLoopBackOff.`;
  } else if (memReq !== null && i.memUse > memReq) {
    memState = 'over-request';
    memRun = `Runs, using ${i.memUse}Mi: more than its ${memReq}Mi request. Fine while the node has spare memory, but under memory pressure it is a candidate for eviction.`;
  } else memRun = `Runs, using ${i.memUse}Mi${memLim === null ? '; with no limit it can grow until the node runs out' : ''}.`;
  let hpa: string;
  let desired = i.replicas;
  if (!cpuReq) hpa = 'The HPA cannot work: "failed to get cpu utilization: missing request for cpu". Utilization is measured against the request.';
  else {
    const util = (100 * Math.min(i.cpuUse, cpuLim ?? Infinity)) / cpuReq;
    const ratio = util / i.target;
    if (Math.abs(ratio - 1) <= 0.1) hpa = `Average utilization ${Math.round(util)}% against a ${i.target}% target: within the 10% tolerance, so it stays at ${i.replicas} replicas.`;
    else {
      desired = Math.ceil(i.replicas * ratio);
      hpa = `Average utilization ${Math.round(util)}% against a ${i.target}% target: desired = ceil(${i.replicas} × ${Math.round(util)} / ${i.target}) = ${desired} replicas.`;
    }
    if (cpuState === 'throttled') hpa += ' Utilization is capped by the limit, so a throttled pod looks less busy than it is.';
  }
  return { cpuReq, memReq, qos, qosWhy, sched, fit, cpuRun, memRun, cpuState, memState, hpa, desired, notes, errors };
}

/* ======================= SLO ======================= */
export function fmtDuration(sec: number): string {
  if (!isFinite(sec)) return 'never';
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60);
  if (d) return `${d}d ${h}h${m ? ` ${m}m` : ''}`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m${s ? ` ${s}s` : ''}`;
  return `${s}s`;
}
export const BURN_RULES = [
  { burn: 14.4, long: '1h', short: '5m', action: 'page', spent: '2% of the budget in 1 hour' },
  { burn: 6, long: '6h', short: '30m', action: 'page', spent: '5% of the budget in 6 hours' },
  { burn: 1, long: '3d', short: '6h', action: 'ticket', spent: '10% of the budget in 3 days' },
];
export function sloModel(slo: number, days: number, perDay: number, errPct: number) {
  const budget = 1 - slo / 100;
  const windowSec = days * 86400;
  const downtime = budget * windowSec;
  const badReq = budget * perDay * days;
  const burn = budget > 0 ? errPct / 100 / budget : Infinity;
  const lasts = burn > 0 ? windowSec / burn : Infinity;
  const firing = BURN_RULES.filter((r) => burn >= r.burn);
  return { budget, downtime, perDayDown: budget * 86400, badReq, burn, lasts, firing, windowSec };
}
