import { bindRange } from './ui-range.js';
import { ideaSegments, ideaColors, makePool, windowIndices, select, describe, fmt, tFromPos, posFromT, seedFor, T_RANGE, K_RANGE } from './w-samples-lib.js';

const BASE = new URL('../data/samples/', import.meta.url);
const LABELS = { gift: 'Birthday gift', city: 'City', firstdate: 'First date', dinner: 'Dinner', story: 'Story opening' };
const DEFAULT_T = { sample: 0.8, map: 10 };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const fmtT = (mode, T) => (mode === 'map' ? (T >= 100 ? T.toFixed(0) : T.toFixed(1)) : T.toFixed(2));

export function mount(root) {
  root.classList.add('w-samples');
  const S = { index: null, prompt: 0, K: 5, counter: 0, sampleCounter: 0, mode: 'map', pos: { sample: posFromT('sample', DEFAULT_T.sample), map: posFromT('map', DEFAULT_T.map) }, pools: {}, view: null };
  const uid = 'wsm' + Math.random().toString(36).slice(2, 7);

  root.innerHTML = `
    <div class="w-samples-head">
      <div class="chips" role="group" aria-label="Prompt" data-prompts></div>
      <div class="w-samples-step" role="group" aria-label="Number of answers K">
        <span class="fig-label">Answers K</span>
        <button type="button" class="btn-icon" data-k="-1" aria-label="Fewer answers">−</button>
        <output class="fig-num" data-kval aria-live="polite"></output>
        <button type="button" class="btn-icon" data-k="1" aria-label="More answers">+</button>
      </div>
    </div>
    <p class="w-samples-prompt" data-ptext></p>
    <div class="w-samples-cols">
      <section class="w-samples-col w-samples-anc" aria-labelledby="${uid}-h1">
        <div class="w-samples-ctl"><h3 class="fig-h" id="${uid}-h1" data-h1></h3><button type="button" data-draw>Draw again</button></div>
        <div data-panel="anc"></div>
        <p class="w-samples-metrics" data-met="anc"></p>
      </section>
      <section class="w-samples-col w-samples-pdpp" aria-labelledby="${uid}-h2">
        <div class="w-samples-ctl"><h3 class="fig-h" id="${uid}-h2" data-h2></h3></div>
        <div data-panel="pdpp"></div>
        <p class="w-samples-metrics" data-met="pdpp"></p>
        <div class="w-samples-more">
        <div class="w-samples-ctl">
          <div class="seg" role="group" aria-label="Mode">
            <button type="button" data-mode="map" title="PoolDPP-MAP: the set of largest determinant, chosen greedily from the pool">PoolDPP-MAP (most likely set)</button>
            <button type="button" data-mode="sample" title="PoolDPP-Samp: a random set drawn from the K-DPP on the pool">PoolDPP-Samp (random set)</button>
          </div>
          <button type="button" data-again hidden>Sample again</button>
        </div>
        <div class="w-samples-trow">
          <label for="${uid}-t" class="fig-label">Global temperature T</label>
          <span class="fig-note" data-tmin></span>
          <input id="${uid}-t" type="range" min="0" max="1000" step="1" data-t>
          <span class="fig-note" data-tmax></span>
          <output class="fig-num w-samples-tval" for="${uid}-t" data-tval></output>
        </div>
        <p class="w-samples-tnote fig-note" data-tnote></p>
        </div>
      </section>
    </div>
    <p class="w-samples-legend-note fig-note">Diversity is the log-determinant of the Gram matrix of the K selected embeddings. Quality is the mean log-probability of the K answers under the model.</p>
    <p class="w-samples-caption fig-note" data-caption></p>
    <p class="w-samples-link"><a href="/demo/">Try your own prompt in the live demo</a></p>
    <p class="w-samples-err" role="alert" data-err hidden></p>`;
  const $ = (s) => root.querySelector(s);
  bindRange($('[data-t]'));
  const segP = $('[data-prompts]');

  function buildPrompts() {
    segP.textContent = '';
    S.index.forEach((p, i) => { const b = el('button', null, LABELS[p.id] || p.id); b.type = 'button'; b.dataset.p = i; segP.append(b); });
  }
  async function getPool(i) {
    if (S.pools[i]) return S.pools[i];
    const p = S.index[i];
    const loadIdeas = p.ideas ? fetch(new URL(p.ideas, BASE)).then((r) => { if (!r.ok) throw new Error('ideas'); return r.json(); }).catch(() => null) : Promise.resolve(null);
    const [j, g, ide] = await Promise.all([fetch(new URL(p.pool, BASE)).then((r) => r.json()), fetch(new URL(p.gram, BASE)).then((r) => r.arrayBuffer()), loadIdeas]);
    const pool = makePool(j, g);
    pool.ideas = { name: new Map(((ide && ide.ideas) || []).map((x) => [x.id, x.name])), spans: new Map(Object.entries((ide && ide.spans) || {})) };
    return (S.pools[i] = pool);
  }

  function panel(host, d, pool, kind, colors) {
    host.textContent = '';
    const ol = el('ol', 'w-samples-list');
    d.set.forEach((idx, a) => {
      const li = el('li'); li.dataset.a = a; li.dataset.kind = kind;
      const num = el('span', 'w-samples-num', String(a + 1));
      const body = el('div', 'w-samples-body');
      const txt = el('button', 'w-samples-text btn-plain'); txt.type = 'button';
      for (const seg of ideaSegments(pool.texts[idx], pool.ideas.spans.get(pool.texts[idx]))) {
        if (seg.idea) {
          const sp = el('span', 'w-samples-rep', seg.t); sp.title = pool.ideas.name.get(seg.idea) || seg.idea;
          if (colors.has(seg.idea)) sp.style.setProperty('--rep', `var(--hl-${colors.get(seg.idea)})`);
          txt.append(sp);
        } else txt.append(document.createTextNode(seg.t));
      }
      txt.setAttribute('aria-expanded', 'false');
      txt.addEventListener('click', () => { const o = li.classList.toggle('open'); txt.setAttribute('aria-expanded', String(o)); });
      body.append(txt);
      if (d.same[a] >= 0) body.append(el('span', 'w-samples-dup', `same as ${d.same[a] + 1}`));
      li.append(num, body); ol.append(li);
    });
    host.append(ol);
  }
  function metrics(kind, d) {
    const p = $(`[data-met="${kind}"]`); p.textContent = '';
    const a = el('span', 'w-samples-met', 'Diversity '); a.title = 'Log-determinant of the Gram matrix of the K selected embeddings. Higher is more diverse.';
    a.append(el('b', 'fig-num', fmt(d.diversity, 2)));
    if (d.diversity === -Infinity) a.append(el('span', 'w-samples-dupnote', ' contains a duplicate'));
    const b = el('span', 'w-samples-met', 'quality '); b.title = 'Mean log-probability of the K answers under the model. Higher is more likely.';
    b.append(el('b', 'fig-num', fmt(d.quality, 2)));
    p.append(a, ', ', b, ' (higher is better)');
  }

  async function render() {
    if (!S.index) return;
    let pool;
    try { pool = await getPool(S.prompt); } catch (e) { const er = $('[data-err]'); er.hidden = false; er.textContent = 'The sample data could not be loaded.'; return; }
    const K = S.K, N = pool.N, mode = S.mode, T = tFromPos(mode, S.pos[mode]);
    const ind = describe(pool, windowIndices(S.counter, K, N));
    const dp = describe(pool, select(pool, { mode, T, K, seed: seedFor(S.prompt, K, S.sampleCounter) }));
    const ti = ind.set.map((i) => pool.texts[i]), tp = dp.set.map((i) => pool.texts[i]);
    const colors = ideaColors(ti, tp, (t) => pool.ideas.spans.get(t));
    panel($('[data-panel="anc"]'), ind, pool, 'anc', colors);
    panel($('[data-panel="pdpp"]'), dp, pool, 'pd', colors);
    metrics('anc', ind); metrics('pdpp', dp);
    $('[data-h1]').textContent = `${K} independent samples`;
    $('[data-h2]').textContent = `PoolDPP picks ${K} from the same ${N} draws`;
    $('[data-kval]').textContent = K;
    $('[data-ptext]').textContent = S.index[S.prompt].prompt;
    const p = S.index[S.prompt];
    $('[data-caption]').textContent = `${N} draws at local temperature T′ = ${p.Tprime.toFixed(1)}. Embeddings: Qwen3-Embedding-0.6B.`;
  }

  function syncControls() {
    const mode = S.mode, r = T_RANGE[mode];
    segP.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.p === S.prompt)));
    root.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    const t = $('[data-t]'); t.value = Math.round(S.pos[mode] * 1000);
    const T = tFromPos(mode, S.pos[mode]);
    $('[data-tval]').textContent = fmtT(mode, T);
    t.setAttribute('aria-valuetext', `T = ${fmtT(mode, T)}`);
    $('[data-tmin]').textContent = String(r.min); $('[data-tmax]').textContent = String(r.max);
    $('[data-again]').hidden = mode === 'map';
    $('[data-tnote]').textContent = mode === 'map' ? 'High T ignores likelihood and picks the most different ones.' : 'Low T concentrates on likely answers. High T spreads the random set.';
    root.classList.toggle('is-map', mode === 'map');
    root.querySelector('[data-k="-1"]').disabled = S.K <= K_RANGE.min;
    root.querySelector('[data-k="1"]').disabled = S.K >= K_RANGE.max;
  }
  let raf = 0;
  const update = () => { syncControls(); cancelAnimationFrame(raf); raf = requestAnimationFrame(render); };

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !root.contains(b)) return;
    if (b.dataset.p != null) { S.prompt = +b.dataset.p; S.counter = 0; S.sampleCounter = 0; update(); }
    else if (b.dataset.k) { S.K = Math.max(K_RANGE.min, Math.min(K_RANGE.max, S.K + +b.dataset.k)); update(); }
    else if (b.dataset.mode) { S.mode = b.dataset.mode; update(); }
    else if ('draw' in b.dataset) { S.counter++; update(); }
    else if ('again' in b.dataset) { S.sampleCounter++; update(); }
  });
  $('[data-t]').addEventListener('input', (e) => { S.pos[S.mode] = e.target.value / 1000; update(); });

  fetch(new URL('index.json', BASE)).then((r) => r.json()).then((idx) => { S.index = idx; buildPrompts(); update(); })
    .catch(() => { const er = $('[data-err]'); er.hidden = false; er.textContent = 'The sample data could not be loaded.'; });
  syncControls();
}
