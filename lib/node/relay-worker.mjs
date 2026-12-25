// one CPU core of the relay
import fs from 'fs'; import { parentPort } from 'worker_threads'; import { Las } from 'copc'; import * as F from '../core/format.mjs'; import { relayJobs } from './relay-jobs.mjs';
const jobs = relayJobs(await F.createCodec(fs.readFileSync(new URL('../core/codec.wasm', import.meta.url))), await Las.PointData.createLazPerf());
parentPort.on('message', m => { try { const t = performance.now(), ok = jobs[m.job](m); if (m.job === 'node') ok.ms = performance.now() - t; parentPort.postMessage({ ok }); } catch (e) { parentPort.postMessage({ error: e.message || String(e) }); } });
