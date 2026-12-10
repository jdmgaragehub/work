'use strict';
/**
 * V2 panels (B12): restorative (Restorative Environments & Nature), animals (Human–Animal Interaction &
 * Animal-Assisted Interventions), wellbeing (Wellbeing Activities). Contract: docs/PANEL_API.md.
 * Study numbers appear only through api.factLine(id); anything generated here is labelled "Simulated data"
 * or "Illustrative". Evidence grades are derived from facts.json confidence/replication, never typed.
 */

const paras = (api, list) => list.map((t) => api.h('p', { html: t }));
const H3 = (api, t) => api.h('h3', null, t);

function glossRow(api, terms) {
  const out = api.h('p', { class: 'note', 'aria-live': 'polite' });
  const row = api.h('div', { class: 'row', role: 'group', 'aria-label': 'Glossary terms' }, api.h('span', { class: 'note' }, 'Glossary:'));
  for (const t of terms) {
    const g = api.glossary(t);
    if (!g) continue;
    row.appendChild(api.btn(g.term, () => {
      const ur = api.sim.settings.lang === 'ur' && g.ur ? ` <span lang="ur" dir="rtl">(${api.esc(g.ur)})</span>` : '';
      out.innerHTML = `<b>${api.esc(g.term)}</b>${ur}: ${api.esc(g.def)}`;
      api.emit('glossary:lookup', { term: g.term });
    }, 'ghost'));
  }
  return api.h('div', null, row, out);
}
const factLines = (api, ids) => ids.filter((id) => api.fact(id)).map((id) => api.factLine(id));

/** Evidence grade in words, derived only from a fact's confidence + replication fields. */
function grade(f) {
  if (!f) return 'not yet graded';
  if (f.confidence !== 'verified') return 'figure under verification';
  return { robust: 'Consistent, mostly small effects', mixed: 'Mixed / limited evidence', failed: 'Did not replicate', contested: 'Contested', 'n/a': 'Not applicable' }[f.replication] || f.replication;
}
function go(api, zone, msg) { api.goZone(zone); api.toast(msg); }
/** Show the player's own runs of a paradigm via the paradigm's analyse(), if any exist. */
function ownRuns(api, id) {
  const rows = (api.sim.datasets[id] || []).filter((r) => r.block !== 'practice');
  const spec = api.paradigm && api.paradigm(id);
  const box = api.h('div');
  if (!rows.length || !spec) { box.appendChild(api.h('p', { class: 'note' }, 'No runs yet. Run the experiment and your results (and a pooled analysis of all your runs) will appear here.')); return box; }
  try {
    const res = spec.analyse(rows, {});
    box.appendChild(api.h('pre', { class: 'out' }, res.lines.join('\n')));
    if (res.chart) box.appendChild(res.chart(api.charts));
  } catch (e) { box.appendChild(api.h('p', { class: 'note' }, 'Analysis unavailable: ' + e.message)); }
  return box;
}

// ------------------------------------------------------------------ restorative
const SETTINGS = {
  grove: { label: 'Grove lakeside path', v: [8, 8, 7, 7] },
  readgarden: { label: 'Reading garden bench', v: [6, 6, 4, 8] },
  cafe: { label: 'Café terrace at rush hour', v: [5, 4, 3, 5] },
  road: { label: 'Commercial road footpath', v: [4, 2, 4, 3] },
  exam: { label: 'Exam hall', v: [1, 1, 2, 3] },
};
const QUALITIES = ['Being away', 'Soft fascination', 'Extent', 'Compatibility'];
const restorative = {
  id: 'restorative',
  render(body, api) {
    const { h, btn } = api;
    body.append(...paras(api, [
      'Environmental psychology asks how places shape thinking, feeling and behaviour. Two theories explain why a walk among trees or a view of water can feel refreshing.',
      '<b>Attention Restoration Theory (ART)</b> starts from <i>directed attention</i>: the effortful focus you use to ignore distractions while studying or driving. It tires with use, and a tired system makes you irritable and error-prone. ART proposes that some places let directed attention rest because they offer <i>being away</i> (a mental change of scene), <i>soft fascination</i> (gently interesting things such as leaves moving or clouds, which hold attention without effort), <i>extent</i> (a coherent world rich enough to explore) and <i>compatibility</i> (the place fits what you want to do).',
      '<b>Stress Recovery Theory (SRT)</b> takes a faster, more emotional route: unthreatening natural scenes trigger quick positive feelings and lower physiological arousal, so the body recovers from stress. ART is mainly about <i>cognitive</i> fatigue; SRT is mainly about <i>stress and affect</i>. They are complementary, and both are tested by comparing natural and urban settings.',
      'How strong is the evidence? Classic experiments found better attention after nature walks or nature pictures, but later reviews show benefits mostly on demanding working-memory tasks, with small samples and varied methods. Read the badges below: <b>mixed</b> means "promising but not settled". A good student treats a single study as a hypothesis to replicate, not a fact to post on social media.',
    ]));
    body.append(...factLines(api, ['F-ART', 'F-SRT', 'F-BERMAN08']));
    body.appendChild(glossRow(api, ['Attention Restoration Theory', 'Directed attention', 'Soft fascination', 'Stress Recovery Theory', 'Restorative environment', 'Biophilia hypothesis', 'Directed attention fatigue']));

    body.appendChild(H3(api, 'Restorativeness rater (illustrative)'));
    body.appendChild(h('p', null, 'Choose a ZEHN place and rate it on the four ART qualities (0–10). Default values are illustrative guesses by the designers, not measurements — change them to match your own experience, then visit the place to check.'));
    const st = { key: 'grove', v: SETTINGS.grove.v.slice() };
    const sliders = h('div'), chart = h('div'), out = h('p', { 'aria-live': 'polite' });
    const draw = () => {
      chart.innerHTML = '';
      chart.appendChild(api.charts.bar(QUALITIES.map((q, i) => ({ name: q, value: st.v[i] })), { label: `ART qualities: ${SETTINGS[st.key].label} (your ratings)`, yl: 'rating 0–10', yr: [0, 10] }));
      const m = st.v.reduce((a, b) => a + b, 0) / 4;
      out.innerHTML = `Mean restorativeness: <b>${m.toFixed(1)}</b> / 10 — ${m >= 6.5 ? 'likely to support recovery of directed attention' : m >= 4 ? 'partly restorative' : 'unlikely to rest directed attention'} (illustrative rule of thumb, not a validated cut-off).`;
      api.emit('restoration:rate', { place: st.key, mean: m });
    };
    const build = () => {
      sliders.innerHTML = '';
      QUALITIES.forEach((q, i) => sliders.appendChild(api.slider(q, { min: 0, max: 10, step: 1, value: st.v[i], onInput: (v) => { st.v[i] = v; draw(); } })));
      draw();
    };
    body.appendChild(api.select('Place', Object.keys(SETTINGS).map((k) => ({ value: k, label: SETTINGS[k].label })), st.key, (k) => { st.key = k; st.v = SETTINGS[k].v.slice(); build(); }));
    body.append(sliders, chart, out);
    build();

    body.appendChild(H3(api, 'Run the experiment: nature restoration'));
    body.append(...paras(api, [
      'The <b>nature_restoration</b> paradigm measures sustained attention with the SART (press for every digit except 3) before and after a 3-minute guided walk. The seed assigns each run to the <b>Grove</b> or the <b>commercial road</b> (between-subjects). Your change scores are compared with a <i>t</i>-test; until you have several runs per walk, a clearly labelled simulated class is used.',
      'Field version: run the SART, really walk your avatar through the Grove (or along the district road) for three minutes, then run it again — and compare with classmates who walked the other route.',
    ]));
    body.appendChild(h('div', { class: 'row' },
      btn('Run nature restoration', () => api.runParadigm('nature_restoration'), 'primary'),
      btn('Run a simulated participant (bot)', () => api.runParadigm('nature_restoration', { bot: true, quick: true })),
      btn('Go to the Grove', () => go(api, 'grove', 'Heading to the Forest Garden — follow the lakeside path.'), 'teal'),
      btn('Go to the commercial road', () => go(api, 'district', 'Heading out to the commercial district.'), 'teal'),
      btn('Go to the Reading Garden', () => go(api, 'readgarden', 'Heading to the Reading Garden.'), 'teal')));
    body.appendChild(h('p', null, 'Your results so far: ', api.simLabel('Simulated data where marked')));
    body.appendChild(ownRuns(api, 'nature_restoration'));

    body.appendChild(H3(api, 'Think like a reviewer'));
    const crit = h('p', { 'aria-live': 'polite', class: 'note' });
    const Qs = [
      ['Why assign the walk by seed instead of letting people choose?', 'Random assignment stops people who already feel fresh (or who like nature) from picking the Grove, so group differences are more likely caused by the walk.'],
      ['Why measure attention before the walk too?', 'The pre-test lets you analyse change scores, removing stable differences between people, and shows whether the groups started equal.'],
      ['Why might a small study find a big effect that later shrinks?', 'Small samples produce noisy estimates; the most striking ones are the most likely to be published (the "winner\'s curse"). Replication with larger samples gives a truer size.'],
    ];
    body.appendChild(h('div', { class: 'row' }, Qs.map(([q, a]) => btn(q, () => { crit.innerHTML = `<b>${api.esc(q)}</b> ${api.esc(a)}`; api.emit('critique:shown', { panel: 'restorative' }); }, 'ghost'))));
    body.appendChild(crit);
  },
};

// ------------------------------------------------------------------ animals
const animals = {
  id: 'animals',
  render(body, api) {
    const { h, btn } = api;
    body.append(...paras(api, [
      '<b>Human–animal interaction (HAI)</b> research studies the relationships between people and animals — pets, working dogs, farm and zoo animals — and how they affect both sides. <b>Animal-assisted interventions (AAI)</b> deliberately include animals in health, education or social care: <i>animal-assisted therapy</i> (goal-directed, led by a trained professional), <i>animal-assisted education</i> (for example, children reading to a calm dog) and <i>animal-assisted activities</i> (informal visits).',
      'Several mechanisms have been proposed: animals offer non-judgemental social contact, shift attention away from worries, prompt touch and play, and give people a reason to walk and talk with others. These are plausible, but plausible is not proven.',
      'The honest summary is that the evidence is <b>mixed</b>. Many studies report people feeling calmer or happier after contact with an animal, but many are small, lack a control group, or let participants choose to take part — so expectations and novelty could explain the results. AAI may be a useful <i>addition</i> to care; it is not a replacement for evidence-based treatment.',
      'Good HAI practice puts <b>animal welfare</b> first. In ZEHN the animals can always walk away, a full animal politely refuses food (overfeeding harms animals), only species-appropriate foods are offered, and there are no sudden loud sounds near animals. If animals are not right for you (phobia or allergy), switch on <i>Animal-free mode</i> in Settings.',
    ]));
    body.append(...factLines(api, ['F-AAI']));
    body.appendChild(glossRow(api, ['Human–animal interaction', 'Animal-assisted intervention', 'Animal-assisted therapy', 'Animal welfare', 'Satiety', 'Demand characteristics', 'One-group pretest–posttest design']));

    body.appendChild(H3(api, 'Why a control group matters (illustrative model)'));
    body.appendChild(h('p', null, 'Imagine two groups rating their mood before and after a session: one meets a therapy dog, the other sits in the same room with a magazine. Set how much mood rises just from expecting to feel better (and having a break), and how much the animal itself adds. A one-group study sees only the first bar pair; the control group reveals the true animal effect.'));
    const m = { expect: 6, animal: 3 };
    const chart = h('div'), out = h('p', { 'aria-live': 'polite' });
    const draw = () => {
      chart.innerHTML = '';
      const pre = 50;
      chart.appendChild(api.charts.bar([
        { name: 'Dog: before', value: pre }, { name: 'Dog: after', value: pre + m.expect + m.animal },
        { name: 'Control: before', value: pre }, { name: 'Control: after', value: pre + m.expect },
      ], { label: 'Illustrative mood ratings (0–100) — Simulated data', yl: 'mood', yr: [0, 100] }));
      chart.appendChild(api.simLabel('Simulated data — illustrative model, not study results'));
      out.innerHTML = `One-group study would credit the dog with <b>${m.expect + m.animal}</b> points; the controlled comparison shows the dog adds <b>${m.animal}</b>. ${m.animal === 0 ? 'Here the whole change is expectation and the break — the animal adds nothing.' : ''}`;
      api.emit('design:explore', { panel: 'animals', expect: m.expect, animal: m.animal });
    };
    body.append(
      api.slider('Rise from expectation and a break', { min: 0, max: 15, step: 1, value: m.expect, onInput: (v) => { m.expect = v; draw(); } }),
      api.slider('Extra rise caused by the animal', { min: 0, max: 15, step: 1, value: m.animal, onInput: (v) => { m.animal = v; draw(); } }),
      chart, out);
    draw();

    body.appendChild(H3(api, 'Spot the weakness'));
    const claim = 'A university reports: "Students who chose to visit our therapy-dog room before exams said they felt much less stressed afterwards. Dogs cure exam anxiety!"';
    body.appendChild(h('blockquote', null, claim));
    const opts = [
      ['selfsel', 'Self-selection: dog lovers chose to come', true],
      ['control', 'No control group', true],
      ['self', 'Only self-report, collected by the organisers (demand characteristics)', true],
      ['overclaim', '"Cure" overstates a short-term feeling', true],
      ['n', 'Dogs cannot feel stress', false],
    ];
    const picked = new Set();
    const fb = h('p', { 'aria-live': 'polite' });
    const row = h('div', { class: 'row', role: 'group', 'aria-label': 'Possible weaknesses' });
    for (const [id, label] of opts) {
      const b = btn(label, () => { if (picked.has(id)) picked.delete(id); else picked.add(id); b.setAttribute('aria-pressed', String(picked.has(id))); b.textContent = (picked.has(id) ? '✓ ' : '') + label; }, 'ghost', { 'aria-pressed': 'false' });
      row.appendChild(b);
    }
    body.append(row, btn('Check my answer', () => {
      const right = opts.filter((o) => o[2]).map((o) => o[0]);
      const hits = right.filter((x) => picked.has(x)).length, wrong = [...picked].filter((x) => !right.includes(x)).length;
      fb.innerHTML = `You found <b>${hits}</b> of ${right.length} real weaknesses${wrong ? ` and picked ${wrong} that is not a design flaw (animal stress is real and is a welfare issue, but it does not explain this result)` : ''}. A better study: randomly assign volunteers to dog or control sessions, measure stress before and after with the same questionnaire, and keep the person collecting data unaware of the condition.`;
      api.emit('quiz:practice', { panel: 'animals', hits });
    }, 'primary'), fb);

    body.appendChild(H3(api, 'Your own pre/post ratings'));
    body.appendChild(h('p', null, 'Feed or pet an animal gently in the Grove (respect a full animal\'s refusal), then rate your mood before and after with the ', h('b', null, 'mood_after_animal_contact'), ' paradigm. For learning only, not a diagnosis.'));
    body.appendChild(h('div', { class: 'row' },
      btn('Rate mood before/after animal contact', () => api.runParadigm('mood_after_animal_contact'), 'primary'),
      btn('Run a simulated participant (bot)', () => api.runParadigm('mood_after_animal_contact', { bot: true, quick: true })),
      btn('Go to the Grove & Mini Zoo', () => go(api, 'grove', 'Heading to the Grove — approach an animal slowly and press E.'), 'teal'),
      btn('Animal-free mode (Settings)', () => api.openPanel('settings'))));
    body.appendChild(ownRuns(api, 'mood_after_animal_contact'));
  },
};

// ------------------------------------------------------------------ wellbeing
const ACTS = [
  { id: 'mindful', label: 'Mindful tea (café) / breathing (pavilion)', fact: 'F-MINDFUL', zone: 'cafe' },
  { id: 'art', label: 'Painting in the art studio', fact: 'F-ARTTHERAPY', zone: 'pavilion' },
  { id: 'music', label: 'Listening to or making music', fact: 'F-MUSICWB', zone: 'pavilion' },
  { id: 'garden', label: 'Gardening plot', fact: 'F-GARDEN', zone: 'pavilion' },
  { id: 'nature', label: 'Walk in the Grove', fact: 'F-ART', zone: 'grove' },
  { id: 'animal', label: 'Time with an animal', fact: 'F-AAI', zone: 'grove' },
];
const wellbeing = {
  id: 'wellbeing',
  render(body, api) {
    const { h, btn } = api;
    body.append(...paras(api, [
      'Positive psychology studies what helps people function well, not only what goes wrong. The Activity &amp; Wellbeing Pavilion and the Chai Café let you try everyday activities that research links to wellbeing: <b>mindful</b> breathing over a cup of tea, <b>painting</b>, <b>chess</b>, <b>yoga</b> and <b>gardening</b>; the Grove adds nature and animals.',
      'Each activity carries an <b>evidence grade</b> taken from its fact card. Grades differ: brief mindfulness and music show consistent but mostly <i>small</i> effects across many trials; arts, gardening and animal-assisted activities have promising but more <i>mixed</i> evidence, often from small or uncontrolled studies. None of them replaces professional help for a mental-health condition.',
      'Why might they help? Common ingredients include a break from demands, absorbing attention (flow), gentle physical activity, social contact and a sense of mastery. When a study finds a benefit, ask which ingredient did the work — and whether a comparison activity would have done just as well.',
    ]));
    const rows = ACTS.map((a) => { const f = api.fact(a.fact); return [api.esc(a.label), api.esc(grade(f)), f ? `${api.esc(f.confidence)} · ${api.esc(f.replication)}` : '—', `<code>${a.fact}</code>`]; });
    body.appendChild(api.table(['Activity', 'Evidence grade (from facts.json)', 'Badge', 'Fact'], rows));
    body.append(...factLines(api, ['F-MINDFUL', 'F-ARTTHERAPY', 'F-MUSICWB', 'F-GARDEN']));
    body.appendChild(glossRow(api, ['Mindfulness', 'Wellbeing', 'Flow', 'Horticultural therapy', 'Art therapy', 'Music intervention', 'Savouring', 'Evidence grade']));

    body.appendChild(H3(api, 'Plan a wellbeing week'));
    body.appendChild(h('p', null, 'Set minutes per week for each activity. The chart shows your plan; the text reminds you which choices rest on stronger evidence. Variety and enjoyment matter: an activity you keep doing beats a "best" one you drop.'));
    const plan = { mindful: 20, art: 30, music: 30, garden: 0, nature: 40, animal: 0 };
    const chart = h('div'), out = h('p', { 'aria-live': 'polite' });
    const draw = () => {
      chart.innerHTML = '';
      chart.appendChild(api.charts.bar(ACTS.map((a) => ({ name: a.id, value: plan[a.id] })), { label: 'Your planned minutes per week', yl: 'minutes', W: 560 }));
      const total = Object.values(plan).reduce((s, v) => s + v, 0);
      const strong = ACTS.filter((a) => plan[a.id] > 0 && api.fact(a.fact) && api.fact(a.fact).replication === 'robust').map((a) => a.label);
      out.innerHTML = `Total: <b>${total}</b> minutes. ${strong.length ? 'Consistent-evidence choices in your plan: ' + api.esc(strong.join('; ')) + '.' : 'Your plan has no activity with consistent evidence yet — that is fine if you enjoy it, but know the evidence is mixed.'} This is a reflection tool, not advice or a prescription.`;
      api.emit('wellbeing:plan', { total });
    };
    for (const a of ACTS) body.appendChild(api.slider(a.label, { min: 0, max: 120, step: 10, value: plan[a.id], onInput: (v) => { plan[a.id] = v; draw(); }, fmt: (v) => v + ' min' }));
    body.append(chart, out);
    draw();

    body.appendChild(H3(api, 'Try them in the world'));
    body.appendChild(h('div', { class: 'row' },
      btn('Go to the Chai Café (mindful tea)', () => go(api, 'cafe', 'Heading to the Chai Café — use the counter for a 60-second mindful tea moment.'), 'teal'),
      btn('Go to the Wellbeing Pavilion', () => go(api, 'pavilion', 'Heading to the Pavilion — art, chess, yoga and the gardening plot.'), 'teal'),
      btn('Go to the Reading Garden', () => go(api, 'readgarden', 'Heading to the Reading Garden.'), 'teal'),
      btn('Positive Psychology panel', () => api.openPanel('positive')),
      btn('Restorative Environments panel', () => api.openPanel('restorative'))));
    body.appendChild(h('p', { class: 'note' }, 'If you are struggling for more than a couple of weeks, please talk to someone you trust or a professional. The Settings panel lists help options.'));
  },
};

module.exports = [restorative, animals, wellbeing];
module.exports.helpers = { grade };
