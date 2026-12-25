// Runs the converter on several cores: one Worker with its own instance per core. They share files but no memory, so a page needs no special HTTP
// headers for this. Every instance runs the whole conversion; only the jobs of each loop are split. See src/crew.rs
const join = list => { const out = new Uint8Array(list.reduce((s, b) => s + b.length, 0)); let at = 0; for (const b of list) { out.set(b, at); at += b.length; } return out; };
/** workers: things with post(message, move) and listen(callback). start: what every worker needs, see worker.mjs */
export function run(workers, start, log = () => { }) {
  return new Promise((ok, no) => {
    // loops[k]: the k-th loop of the conversion. An instance that comes late to a loop just gets its results
    const loops = [], at = workers.map(() => 0), memory = []; let ended = 0;
    const give = (me, k) => { const q = loops[k]; at[me] = k + 1; workers[me].post({ bytes: q.all }); if (++q.given === workers.length) loops[k] = null; };
    const asked = (me, { of, item, bytes }) => {
      const k = at[me], q = loops[k] ??= { next: 0, done: 0, results: [], waiting: [], given: 0 }, share = of < 0, all = share ? workers.length : of;
      if (share) { q.results[me] = bytes; q.done++; } else if (item >= 0) { q.results[item] = bytes; q.done++; }
      if (!share && q.next < of) return workers[me].post({ item: q.next++ });
      q.waiting.push(me);
      if (q.done === all) { q.all ??= join(q.results); q.results = []; for (const w of q.waiting.splice(0)) give(w, k); }
    };
    workers.forEach((w, me) => w.listen(m => {
      if (m.ready) w.post({ start: { ...start, me } }); else if (m.log !== undefined) log(m.log); else if (m.error) no(new Error(m.error.replace(/^error: /, '')));
      else if (m.end === 1) { memory[me] = m.memory; if (++ended === workers.length) ok({ memory }); } else if (m.end) no(new Error('the conversion has stopped')); else asked(me, m);
    }));
  });
}
