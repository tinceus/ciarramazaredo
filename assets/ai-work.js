/* /ai-work: a simulated Mac for two workflows. With no JS the page is the flat list the build wrote.
   Every visible string comes from the page's <template id="ow-ui">. Steps come from the #ow-flow data, which the
   build computed from the n8n file and the recorded script run. Nothing here sends anything anywhere. */
(function () {
  const root = document.querySelector('[data-ow]');
  if (!root || !window.OW_RENDER) return;
  const R = window.OW_RENDER, F = JSON.parse(document.getElementById('ow-flow').textContent);
  const T = Object.fromEntries([...document.getElementById('ow-ui').content.querySelectorAll('p[data-k]')].map((p) => [p.dataset.k, p.textContent]));
  const fmt = R.fmt, esc = R.esc;
  const items = [...root.querySelectorAll('.ow-item')], list = root.querySelector('.ow-items');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = (tag, attrs = {}, text) => { const n = document.createElement(tag); Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v)); if (text !== undefined) n.textContent = text; return n; };
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
  const appName = (id) => F.apps[id].name;
  // the form's time stamp: now, on this device; a fixed clock in the address is used for the video pictures
  const pad2 = (x) => String(x).padStart(2, '0');
  const nowLabel = () => { const c = new URLSearchParams(location.search).get('clock'), d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + (c || pad2(d.getHours()) + ':' + pad2(d.getMinutes())); };
  const GLYPH = { files: '❐', form: '▭', n8n: '◇', sheets: '▦', gmail: '✉', slack: '#', calendar: '▤', terminal: '›', registers: '▦', brief: '≡' };

  /* ---------- Live scoring on the article's form (phone, no desk) ---------- */
  root.querySelectorAll('[data-lead]').forEach((box) => {
    const form = box.querySelector('form'), tabs = [...box.querySelectorAll('[role="tab"]')];
    const out = { score: box.querySelector('[data-score]'), tier: box.querySelector('[data-tier]'), bar: box.querySelector('[data-bar]'), reasons: box.querySelector('[data-reasons]') };
    let current = 0;
    box.fill = (s) => { F.lead.fields.forEach((k) => { form.elements[k].value = s[k] || ''; }); render(); };
    box.read = () => Object.fromEntries(F.lead.fields.map((k) => [k, form.elements[k].value]));
    box.sample = () => current;
    function render() {
      if (typeof scoreLead !== 'function') { out.tier.textContent = T.score_failed; return; }
      const r = scoreLead(Object.fromEntries(F.lead.fields.map((k) => [k, form.elements[k].value.trim()])));
      out.score.textContent = r.score; out.tier.textContent = T['tier_' + r.tier]; out.tier.className = 'ow-chip ' + r.tier;
      out.bar.style.width = r.score + '%';
      out.reasons.textContent = '';
      if (!r.reasons.length) out.reasons.appendChild(el('li', {}, T.no_signals));
      r.reasons.forEach((x) => out.reasons.appendChild(el('li', {}, x.split('+-').join('-'))));
    }
    tabs.forEach((t, i) => t.addEventListener('click', () => { current = i; tabs.forEach((x) => x.setAttribute('aria-selected', x === t ? 'true' : 'false')); box.fill(F.lead.samples[i]); box.dispatchEvent(new CustomEvent('ow-sample', { detail: i })); }));
    tabs.forEach((t, i) => t.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); n.click(); } }));
    form.addEventListener('input', render);
    form.addEventListener('submit', (e) => e.preventDefault());
    box.querySelector('.ow-send').addEventListener('click', () => box.dispatchEvent(new CustomEvent('ow-send')));
    box.querySelector('[data-reset]').addEventListener('click', () => tabs[current].click());
    box.fill(F.lead.samples[0]);
  });
  root.querySelectorAll('[data-calc]').forEach((f) => {
    const o = f.querySelector('.ow-calc-out');
    f.addEventListener('submit', (e) => e.preventDefault());
    f.addEventListener('input', () => {
      const m = f.elements.mins.value.trim(), d = f.elements.days.value.trim();
      if (!m && !d) { o.textContent = T.calc_empty; return; }
      if (!/^\d+(\.\d+)?$/.test(m || '0') || !/^\d+(\.\d+)?$/.test(d || '0')) { o.textContent = T.calc_nums; return; }
      if (!m || !d) { o.textContent = T.calc_both; return; }
      o.textContent = fmt(T.calc_out, { hours: Math.round((m * d / 60) * 10) / 10 });
    });
  });

  /* ---------- Steps for each workflow, computed from the flow data ---------- */
  const leadBox = root.querySelector('[data-lead]');
  function leadRun(rid, input) {
    const spec = F.lead.runs[rid];
    const score = typeof scoreLead === 'function' ? scoreLead(Object.fromEntries(F.lead.fields.map((k) => [k, String(input[k] || '').trim()]))) : F.lead.samples[spec.sample];
    const arts = R.simulate(F.lead, spec, input, score, nowLabel(), F.lead.owner);
    return { rid, score, steps: arts.map((a) => (a.kind === 'nomatch'
      ? { app: a.app, node: a.node, title: T.no_match_title, line: T.no_match, art: a, lever: '', lane: '', cap: '' }
      : Object.assign({ app: a.app, node: a.node, title: F_steps.lead[a.node][0], line: F_steps.lead[a.node][1], art: a }, F_steps.lead[a.node][2]))) };
  }
  // coach copy per node, read from the flat page's own step list (the build wrote it from the data file)
  const F_steps = { lead: {} };
  const extra = (li) => ({ lane: (li.querySelector('.ow-lane') || {}).textContent || '', lever: (li.querySelector('.ow-lever') || {}).textContent || '', cap: (li.querySelector('.ow-cap') || {}).textContent || '' });
  root.querySelectorAll('#lead-scoring .ow-step').forEach((li) => { F_steps.lead[li.dataset.node] = [li.querySelector('h3').textContent, li.querySelector('.ow-line').textContent, extra(li)]; });
  const REGS = root.querySelector('#morning-checks .ow-registers');
  function homeRegs() {
    if (!REGS) return;
    REGS.querySelectorAll('.ow-regtabs').forEach((x) => x.remove());
    REGS.querySelectorAll('.ow-reg').forEach((x) => { x.hidden = false; x.removeAttribute('role'); x.removeAttribute('aria-labelledby'); });
    REGS.querySelectorAll('.ow-hit, .ow-read').forEach((x) => x.classList.remove('ow-hit', 'ow-read'));
    REGS.querySelectorAll('.ow-legend, .ow-printed').forEach((x) => x.remove());
    root.querySelector('#morning-checks .ow-main').appendChild(REGS);
  }
  function homeLead() {
    if (!leadBox) return;
    const main = root.querySelector('#lead-scoring .ow-main');
    main.insertBefore(leadBox, main.querySelector(':scope > .ow-k'));
  }
  const mornSteps = [...root.querySelectorAll('#morning-checks .ow-step')].map((li) => Object.assign({ app: li.dataset.app, title: li.querySelector('h3').textContent, line: li.querySelector('.ow-line').textContent, li, art: li.querySelector('.ow-art') }, extra(li)));

  /* ---------- Layout: the Mac at 1020px and up, a list below, or by choice ---------- */
  const wide = matchMedia('(min-width: 1020px)');
  let view = null, desk = null;
  const switchBtn = el('button', { type: 'button', class: 'ow-switch' }, T.switch);
  root.insertBefore(switchBtn, list);
  switchBtn.addEventListener('click', () => { store.set('ow-view', 'desk'); setView('desk'); });
  items.forEach((it) => {
    const go = el('button', { type: 'button', class: 'ow-card-go' }, T.open);
    it.querySelector('.ow-head').append(go);
    go.addEventListener('click', (e) => { e.stopPropagation(); openSheet(it); });
  });
  function setView(v) {
    if (v === view) return;
    closeSheet(true);
    if (desk) { desk.teardown(); desk = null; }
    view = v;
    root.classList.toggle('ow-list', v === 'list'); root.classList.toggle('ow-desk', v === 'desk');
    switchBtn.hidden = !wide.matches || v === 'desk';
    if (v === 'desk') desk = Desk();
    route();
  }
  const pick = () => setView(wide.matches && store.get('ow-view') !== 'list' ? 'desk' : 'list');
  wide.addEventListener('change', pick);

  /* ---------- Phone: cards open as full-page sheets ---------- */
  let sheet = null, backBar = null, pushed = false;
  function openSheet(it, fromHash) {
    if (view !== 'list') return;
    closeSheet(true);
    sheet = it; it.classList.add('ow-open');
    backBar = el('button', { type: 'button', class: 'ow-back' }, T.back_list);
    backBar.addEventListener('click', () => { if (pushed) history.back(); else { closeSheet(); history.replaceState(null, '', location.pathname); } });
    document.body.appendChild(backBar);
    const h = it.querySelector('.ow-head h2'); h.setAttribute('tabindex', '-1'); h.focus();
    pushed = !fromHash;
    if (!fromHash) history.pushState(null, '', '#' + it.id);
  }
  function closeSheet(silent) {
    if (!sheet) return;
    const it = sheet; sheet = null; it.classList.remove('ow-open');
    if (backBar) { backBar.remove(); backBar = null; }
    if (!silent) it.querySelector('.ow-card-go').focus();
  }
  root.addEventListener('click', (e) => { const it = e.target.closest('.ow-list .ow-item:not(.ow-open)'); if (it && !e.target.closest('a,button,input,select,textarea,summary')) openSheet(it); });
  function route() {
    const it = items.find((x) => '#' + x.id === location.hash);
    if (view === 'list') { if (it) openSheet(it, true); else closeSheet(); }
    else if (desk && it) desk.show(it.id, true);
  }
  addEventListener('popstate', route);
  addEventListener('hashchange', route);

  /* ---------- The Mac ---------- */
  function Desk() {
    const wrap = el('div', { class: 'ow-deskwrap' });
    const life = new AbortController();
    const wfTabs = el('div', { class: 'ow-wftabs', role: 'tablist', 'aria-label': T.wf_tabs });
    items.forEach((it) => { const b = el('button', { type: 'button', role: 'tab', id: 'owt-' + it.id, 'aria-selected': 'false', 'data-id': it.id }, it.dataset.short + ' · ' + it.dataset.kind); wfTabs.appendChild(b); });
    wfTabs.addEventListener('click', (e) => { const b = e.target.closest('[role="tab"]'); if (b) { show(b.dataset.id); b.focus(); } });
    wfTabs.addEventListener('keydown', (e) => {
      const bs = [...wfTabs.children], i = bs.indexOf(document.activeElement);
      if (i > -1 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); const n = bs[(i + (e.key === 'ArrowRight' ? 1 : bs.length - 1)) % bs.length]; n.click(); n.focus(); }
    });
    const row = el('div', { class: 'ow-row' });
    const sim = el('div', { class: 'ow-sim', role: 'tabpanel' });
    const railBox = el('div', { class: 'ow-railbox' });
    const under = el('div', { class: 'ow-under' });
    row.append(sim, railBox);
    wrap.append(wfTabs, row, under);
    root.insertBefore(wrap, list);

    /* mode bar */
    const modebar = el('div', { class: 'ow-modebar' });
    const modes = el('div', { class: 'ow-modes', role: 'group', 'aria-label': T.modes_label });
    const modeBtn = {};
    [['show', T.mode_show], ['try', T.mode_try], ['explore', T.mode_explore]].forEach(([m, t]) => { const b = el('button', { type: 'button', 'aria-pressed': 'false', 'data-mode': m }, t); b.addEventListener('click', () => { setMode(m); b.focus(); }); modes.appendChild(b); modeBtn[m] = b; });
    const label = el('p', { class: 'ow-framelabel' }, T.frame_label);
    const startBtn = el('button', { type: 'button', class: 'ow-textbtn' }, T.start_over);
    const focusBtn = el('button', { type: 'button', class: 'ow-textbtn', 'aria-pressed': 'false' }, T.focus_view);
    startBtn.addEventListener('click', () => { startOver(); startBtn.focus(); });
    focusBtn.addEventListener('click', () => toggleFocus());
    const playBtn = el('button', { type: 'button', class: 'ow-play', 'aria-pressed': 'false' }, T.play);
    let playing = null;
    const stopPlay = () => { clearTimeout(playing); playing = null; playBtn.textContent = T.play; playBtn.setAttribute('aria-pressed', 'false'); };
    const tickPlay = () => {
      if (cur.step >= cur.total) { stopPlay(); return; }
      go(cur.step + 1);
      playing = setTimeout(tickPlay, reduce ? 1400 : 2200);
    };
    playBtn.addEventListener('click', () => {
      if (playing) { stopPlay(); return; }
      if (cur.mode !== 'show') setMode('show');
      playBtn.textContent = T.pause; playBtn.setAttribute('aria-pressed', 'true');
      playing = setTimeout(tickPlay, reduce ? 600 : 900);
    });
    modebar.append(modes, playBtn, label, el('span', { class: 'ow-gap' }), startBtn, focusBtn);
    sim.addEventListener('pointerdown', (e) => { if (playing && !playBtn.contains(e.target)) stopPlay(); });
    sim.addEventListener('keydown', (e) => { if (playing && e.target !== playBtn) stopPlay(); });

    /* the Mac: menu bar, screen, dock */
    const mac = el('section', { class: 'ow-mac', 'aria-label': T.mac_label });
    const bar = el('div', { class: 'ow-menubar', role: 'group', 'aria-label': T.menubar_label });
    const screen = el('div', { class: 'ow-screen' });
    const dock = el('div', { class: 'ow-dock', role: 'toolbar', 'aria-label': T.dock_label });
    mac.append(bar, screen, dock);
    const pointer = el('div', { class: 'ow-pointer', 'aria-hidden': 'true' });
    screen.appendChild(pointer);
    let phaseTimer = null;

    /* step coach */
    const coach = el('div', { class: 'ow-coach' });
    const cMeta = el('p', { class: 'ow-cmeta' }), cTitle = el('h3', { class: 'ow-ctitle' }), cLine = el('p', { class: 'ow-cline' }), cNote = el('p', { class: 'ow-cnote' });
    const voice = el('p', { class: 'ow-sr', 'aria-live': 'polite' });  // the one live message per step
    const cBtns = el('div', { class: 'ow-cbtns' });
    const primary = el('button', { type: 'button', class: 'ow-primary' }), take = el('button', { type: 'button', class: 'ow-textbtn' }, T.take_me);
    const skip = el('button', { type: 'button', class: 'ow-textbtn' }, T.skip), prev = el('button', { type: 'button', class: 'ow-textbtn' }, T.prev);
    cBtns.append(primary, take, skip, prev);
    const cLever = el('p', { class: 'ow-clever' }), cCap = el('p', { class: 'ow-ccap' });
    const swim = el('div', { class: 'ow-swim' });
    coach.append(cMeta, cTitle, cLine, cLever, cCap, cNote, cBtns, swim, voice);
    sim.append(modebar, mac, coach);

    /* menus */
    const menus = [];
    const mark = el('span', { class: 'ow-mark', 'aria-hidden': 'true' }, '●');
    bar.appendChild(mark);
    function menu(name, build, bold) {
      const w = el('div', { class: 'ow-menu' }), btn = el('button', { type: 'button', 'aria-haspopup': 'true', 'aria-expanded': 'false', class: bold ? 'ow-active' : '' }, name), pop = el('div', { role: 'menu', 'aria-label': name });
      w.append(btn, pop); bar.appendChild(w); menus.push({ btn, pop });
      const showMenu = (on) => {
        closeMenus();
        if (!on) return;
        pop.textContent = ''; build(pop); pop.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
        const f = pop.querySelector('[role="menuitem"]'); if (f) f.focus();
      };
      btn.addEventListener('click', () => showMenu(btn.getAttribute('aria-expanded') !== 'true'));
      pop.addEventListener('keydown', (e) => {
        const its = [...pop.querySelectorAll('[role="menuitem"]')], i = its.indexOf(document.activeElement);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); its[(i + (e.key === 'ArrowDown' ? 1 : its.length - 1)) % its.length].focus(); }
        if (e.key === 'Escape') { closeMenus(); btn.focus(); e.stopPropagation(); }
      });
      return btn;
    }
    const mi = (pop, text, fn, href) => { const b = href ? el('a', { role: 'menuitem', href }, text) : el('button', { type: 'button', role: 'menuitem' }, text); if (fn) b.addEventListener('click', () => { const owner = pop.previousElementSibling; closeMenus(); fn(); if (document.activeElement === document.body || !document.activeElement || pop.contains(document.activeElement)) owner.focus(); }); pop.appendChild(b); };
    const closeMenus = () => menus.forEach((m) => { m.pop.classList.remove('open'); m.btn.setAttribute('aria-expanded', 'false'); });
    const appMenu = menu(appName('n8n'), (p) => { mi(p, T.about, () => openNote('about')); mi(p, T.back_workflows, null, '/workflows'); }, true);
    menu(T.menu_view, (p) => { mi(p, T.as_list, () => { store.set('ow-view', 'list'); setView('list'); }); mi(p, T.focus_view, () => toggleFocus()); });
    menu(T.menu_window, (p) => {
      const open = [...wins.values()];
      if (!open.length) { p.appendChild(el('button', { type: 'button', role: 'menuitem', 'aria-disabled': 'true', class: 'ow-empty' }, T.nothing_open)); return; }
      open.forEach((w) => mi(p, w.title, () => raise(w.id)));
      mi(p, T.close_all, () => [...wins.keys()].forEach((id) => closeWin(id)));
    });
    menu(T.menu_help, (p) => { mi(p, T.keys, () => openNote('keys')); mi(p, T.start_over, () => startOver()); });
    const barRight = el('p', { class: 'ow-barright' }), tierLabel = el('span'), clock = el('span', { 'aria-hidden': 'true' });
    barRight.append(tierLabel, clock); bar.appendChild(barRight);
    const q = new URLSearchParams(location.search), still = q.get('still') === '1', fixedClock = q.get('clock');
    if (q.get('logos') === 'off') Object.values(F.apps).forEach((a) => { a.logo = null; });
    const tick = () => { clock.textContent = fixedClock || new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
    tick(); const timer = setInterval(tick, 20000);
    const onDoc = (e) => { if (!e.target.closest('.ow-menu')) closeMenus(); };
    const onKey = (e) => { if (e.key === 'Escape') closeMenus(); };
    document.addEventListener('click', onDoc); document.addEventListener('keydown', onKey);

    /* windows */
    const wins = new Map(); let z = 10;
    const HOME = { form: [3, 4], n8n: [30, 6], sheets: [10, 30], gmail: [36, 22], slack: [44, 40], calendar: [22, 16], terminal: [4, 5], registers: [16, 20], brief: [44, 12], about: [30, 20], keys: [34, 24] };
    function win(id, title) {
      if (wins.has(id)) { raise(id); return wins.get(id); }
      const w = { id, title };
      const node = el('section', { class: 'ow-win', 'aria-labelledby': 'ow-w-' + id, 'data-app': id });
      const tb = el('div', { class: 'ow-titlebar' });
      const lights = el('div', { class: 'ow-lights' });
      [['close', T.btn_close, () => closeWin(id)], ['min', T.btn_min, () => minimise(id)], ['zoom', T.btn_zoom, () => node.classList.toggle('ow-max')]].forEach(([k, t, fn]) => {
        const b = el('button', { type: 'button', class: 'ow-light ow-' + k, 'aria-label': t + ': ' + title }); b.addEventListener('click', fn); lights.appendChild(b);
      });
      tb.append(lights, el('h3', { id: 'ow-w-' + id, tabindex: '-1' }, title), el('span', { class: 'ow-simtag' }, T.sim_tag));
      const body = el('div', { class: 'ow-winbody', tabindex: '0', role: 'region', 'aria-label': title });
      node.append(tb, body);
      const [x, y] = HOME[id] || [20, 20];
      node.style.left = x + '%'; node.style.top = y + '%';
      if (!reduce) node.classList.add('ow-in');
      node.addEventListener('pointerdown', () => raise(id), true);
      node.addEventListener('focusin', () => raise(id));
      node.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); closeWin(id); } });
      drag(node, tb);
      Object.assign(w, { node, body });
      wins.set(id, w); screen.appendChild(node); raise(id);
      drawDock();
      return w;
    }
    function raise(id) {
      const w = wins.get(id); if (!w) return;
      w.node.hidden = false; w.min = false;
      const guided = cur && cur.mode !== 'explore';
      wins.forEach((x) => {
        x.node.classList.toggle('ow-key', x === w);
        x.node.classList.toggle('ow-fill', guided && x === w);  // one window per step, filling the screen between menu bar and dock
        if (guided && x !== w && x.node.contains(document.activeElement)) primary.focus({ preventScroll: true });
        x.node.inert = guided && x !== w;
      });
      w.node.style.zIndex = ++z;
      if (F.apps[id]) appMenu.textContent = appName(id);
      drawDock();
    }
    function nextUp() {  // in a guided mode one window is always in front: the most recent one still open
      if (!cur || cur.mode === 'explore') return;
      const left = [...wins.values()].filter((x) => !x.min).sort((a, b) => Number(b.node.style.zIndex) - Number(a.node.style.zIndex));
      if (left.length) raise(left[0].id);
    }
    function minimise(id) { const w = wins.get(id); if (!w) return; w.min = true; w.node.hidden = true; nextUp(); drawDock(); focusDock(id); }
    function closeWin(id) {
      const w = wins.get(id); if (!w) return;
      if (w.onClose) w.onClose();
      if (REGS && w.node.contains(REGS)) homeRegs();
      if (leadBox && w.node.contains(leadBox)) homeLead();
      w.node.remove(); wins.delete(id); nextUp(); drawDock(); focusDock(id);
    }
    function focusDock(id) { const b = dock.querySelector('[data-app="' + id + '"]') || dock.querySelector('button'); (b || modes.querySelector('button')).focus(); }
    function drag(node, handle) {
      handle.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button') || node.classList.contains('ow-max')) return;
        const sx = e.clientX - node.offsetLeft, sy = e.clientY - node.offsetTop;
        handle.setPointerCapture(e.pointerId);
        const move = (ev) => { node.style.left = Math.max(0, Math.min(screen.clientWidth - 80, ev.clientX - sx)) + 'px'; node.style.top = Math.max(0, Math.min(screen.clientHeight - 40, ev.clientY - sy)) + 'px'; };
        const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up); };
        handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
      });
    }
    function openNote(kind) {
      const w = win(kind, T[kind + '_title']);
      w.body.textContent = '';
      const n = el('div', { class: 'ow-note' });
      Object.keys(T).filter((k) => k.startsWith(kind + '_') && k !== kind + '_title').forEach((k) => n.appendChild(el('p', {}, T[k])));
      w.body.appendChild(n);
      w.node.querySelector('h3').focus();
    }

    /* dock: one button per app, in the order the run reaches them */
    let dockApps = [];
    function drawDock() {
      const had = dock.contains(document.activeElement) ? document.activeElement.dataset.app : null;
      dock.textContent = '';
      dockApps.forEach((id) => {
        const w = wins.get(id);
        const b = el('button', { type: 'button', 'data-app': id, class: w ? (w.min ? 'ow-open ow-minned' : 'ow-open') : '' });
        const g = el('span', { class: 'ow-glyph', 'aria-hidden': 'true' }, F.apps[id].logo ? undefined : GLYPH[id] || '◇');
        if (F.apps[id].logo) g.appendChild(el('img', { src: F.apps[id].logo, alt: '', width: '24', height: '24', class: 'ow-logo' }));  // the owner's own file, unaltered
        b.append(g, el('span', { class: 'ow-dname' }, appName(id)));
        b.addEventListener('click', () => dockPress(id));
        dock.appendChild(b);
      });
      if (had) { const b = dock.querySelector('[data-app="' + had + '"]'); if (b) b.focus({ preventScroll: true }); }  // redrawing must not move the page under the pointer
    }

    /* ---------- state per workflow ---------- */
    let cur = null;   // { id, mode, step, run }
    const state = {};
    function show(id, fromHash) {
      const it = items.find((x) => x.id === id);
      if (!it) return;
      if (playing) stopPlay();
      if (cur) park();
      wfTabs.querySelectorAll('[role="tab"]').forEach((b) => { const on = b.dataset.id === id; b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; });
      sim.setAttribute('aria-labelledby', 'owt-' + id);
      it.classList.add('ow-parked');
      railBox.appendChild(it.querySelector('.ow-rail'));
      under.appendChild(it.querySelector('.ow-value'));
      tierLabel.textContent = it.querySelector('.ow-label').textContent;
      cur = state[id] || (state[id] = { id, mode: 'show', step: 1, rid: id === 'lead-scoring' ? 'A' : 'M', booked: false });
      if (!fromHash) history.replaceState(null, '', '#' + id);
      setMode(cur.mode, true);
    }
    function park() {
      const it = items.find((x) => x.id === cur.id);
      [...wins.keys()].forEach((k) => closeWin(k));
      const body = it.querySelector('.ow-body');
      body.appendChild(railBox.querySelector('.ow-rail'));
      body.appendChild(under.querySelector('.ow-value'));
      homeLead(); homeRegs();
      it.classList.remove('ow-parked');
    }
    function steps() {
      if (cur.id !== 'lead-scoring') return mornSteps;
      const input = cur.mode === 'try' ? leadBox.read() : F.lead.samples[F.lead.runs[cur.rid].sample];
      if (cur.mode === 'try') cur.rid = runForTry();
      let S;
      try { S = leadRun(cur.rid, input).steps; } catch (e) { cur.booked = false; cur.rid = runForTry(); S = leadRun(cur.rid, input).steps; }  // the row decides, never a stored run
      cur.step = Math.min(cur.step, S.length);
      return S;
    }
    function setMode(m, quiet) {
      cur.mode = m;
      Object.entries(modeBtn).forEach(([k, b]) => b.setAttribute('aria-pressed', k === m ? 'true' : 'false'));
      if (cur.id === 'lead-scoring' && m !== 'try') cur.rid = Object.keys(F.lead.runs).find((r) => F.lead.runs[r].sample === leadBox.sample());
      if (cur.id === 'lead-scoring' && m === 'try') { cur.rid = runForTry(); }
      cur.step = 1;
      [...wins.keys()].forEach((k) => closeWin(k));
      draw(quiet);
    }
    function runForTry() {
      const lead = leadBox.read();
      const t = typeof scoreLead === 'function' ? scoreLead(Object.fromEntries(Object.entries(lead).map(([k, v]) => [k, String(v).trim()]))).tier : 'nurture';
      return t === 'hot' ? 'A' : (cur.booked && String(lead.email).trim() ? 'C' : 'B');
    }
    function startOver() {
      cur.booked = false;
      if (cur.id === 'lead-scoring') leadBox.querySelector('[data-reset]').click();
      setMode(cur.mode === 'explore' ? 'show' : cur.mode);
    }

    /* ---------- the step engine ---------- */
    function draw(quiet) {
      const S = steps(), n = cur.step, s = S[n - 1], total = S.length;
      cur.total = total;
      const reached = cur.mode === 'explore' ? S : S.slice(0, n);
      dockApps = [...new Set(reached.map((x) => x.app))];
      if (cur.id === 'lead-scoring') dockApps.unshift('files');
      if (cur.mode === 'explore') {
        cMeta.textContent = T.mode_explore.toUpperCase() + ' · ' + runName();
        cTitle.textContent = T.explore_title; cLine.textContent = T.explore_line; cNote.textContent = '';
        primary.textContent = T.back_guided; primary.disabled = false; take.hidden = skip.hidden = prev.hidden = true;
        drawDock();
        return;
      }
      cMeta.textContent = fmt(T.step_of, { n: String(n).padStart(2, '0'), total: String(total).padStart(2, '0') }) + ' · ' + T['mode_' + cur.mode].toUpperCase() + ' · ' + runName();
      cTitle.textContent = s.title; cLine.textContent = s.line;
      cLever.textContent = s.lever || ''; cCap.textContent = s.cap || '';
      drawSwim(S, n);
      under.querySelectorAll('.ow-v[data-lever]').forEach((v) => v.classList.toggle('ow-on', s.lever && s.lever.startsWith(v.dataset.lever + ':')));
      prev.hidden = n === 1; skip.hidden = n === total; take.hidden = cur.mode !== 'try';
      const waiting = cur.mode === 'try' && waitFor(s);
      cNote.textContent = waiting ? waiting.note : (cur.flash || (n === total ? T.end_note : ''));
      cur.flash = '';
      primary.textContent = cur.mode === 'show' ? T.show_step : T.next;
      primary.disabled = cur.mode === 'try' && waiting && waiting.kind !== 'book';  // at the last step it stays pressable and says it's the end
      drawDock();
      if (!(cur.mode === 'try' && waiting && waiting.kind === 'dock')) openStep(s, S);
      toastFor(s);
      pointTo(s, n);
      voice.textContent = fmt(T.live_step, { n, total, title: s.title, line: s.line }) + (cNote.textContent ? ' ' + cNote.textContent : '');
      markTranscript(n);
      if (!quiet && !reduce) coach.classList.add('ow-pulse'), setTimeout(() => coach.classList.remove('ow-pulse'), 220);
    }
    const runName = () => (cur.id === 'lead-scoring' ? fmt(T.run_label, { run: T['run_' + cur.rid] }) : tierLabel.textContent);
    function waitFor(s) {
      if (cur.step === 1 && cur.id === 'lead-scoring') return { kind: 'send', note: T.wait_send };
      if (s.app === 'calendar') return { kind: 'book', note: T.wait_pick };
      const S2 = steps(), nx = S2[S2.indexOf(s) + 1];
      if (s.app === 'gmail' && cur.rid === 'B' && cur.opened && nx && F.lead.nodes[nx.node].type.endsWith('.wait')) return { kind: 'book', note: T.wait_book };
      if (s.app !== 'n8n' && s.app !== 'form' && !cur.opened) return { kind: 'dock', note: fmt(T.wait_dock, { app: appName(s.app) }) };
      return null;
    }
    function go(n) {
      const S = steps(); cur.step = Math.max(1, Math.min(S.length, n)); cur.opened = false; draw(cur.step === S.length && n > S.length);
    }
    primary.addEventListener('click', () => {
      if (cur.mode === 'explore') { setMode('show'); return; }
      if (cur.mode === 'show' && cur.step === 1 && cur.id === 'lead-scoring') leadBox.fill(F.lead.samples[leadBox.sample()]);
      go(cur.step + 1);
    });
    skip.addEventListener('click', () => go(cur.step + 1));
    prev.addEventListener('click', () => go(cur.step - 1));
    take.addEventListener('click', () => {
      const s = steps()[cur.step - 1], w = waitFor(s);
      let t = null;
      if (w && w.kind === 'send') t = leadBox.querySelector('.ow-send');
      else if (w && w.kind === 'dock') t = dock.querySelector('[data-app="' + s.app + '"]');
      else if (w && w.kind === 'book') t = screen.querySelector('.ow-key [data-slot]') || screen.querySelector('.ow-key [data-book]') || dock.querySelector('[data-app="gmail"]');
      else t = primary;
      if (t) { t.focus(); t.classList.add('ow-target'); setTimeout(() => t.classList.remove('ow-target'), 1200); }
    });
    function dockPress(id) {
      if (id === 'files') { filesWindow(); return; }
      const S = steps(), s = S[cur.step - 1];
      if (cur.mode === 'try' && s && s.app === id && waitFor(s) && waitFor(s).kind === 'dock') { cur.opened = true; draw(); return; }
      const upto = cur.mode === 'explore' ? S : S.slice(0, cur.step);
      const last = [...upto].reverse().find((x) => x.app === id);
      const w = wins.get(id);
      if (last) openStep(last, S, true); else if (w) raise(id);
    }
    if (leadBox) {
      leadBox.addEventListener('ow-send', () => {
        if (!cur || cur.id !== 'lead-scoring') return;
        if (cur.mode === 'try') { cur.booked = false; cur.rid = runForTry(); }
        if (cur.step === 1) go(2);
      }, { signal: life.signal });
      leadBox.addEventListener('ow-sample', () => {
        if (!cur || cur.id !== 'lead-scoring' || cur.mode === 'try') return;
        const rid = Object.keys(F.lead.runs).find((r) => F.lead.runs[r].sample === leadBox.sample());
        if (rid !== cur.rid) { cur.rid = rid; cur.step = Math.min(cur.step, steps().length); cur.flash = fmt(T.run_changed, { run: T['run_' + rid] }); }
        draw(true);
      }, { signal: life.signal });
    }
    function book() {
      if (cur.mode === 'try' && cur.rid === 'B' && !String(leadBox.read().email).trim()) { cNote.textContent = T.no_match; return; }
      if (cur.mode === 'try' && cur.rid === 'B') {
        // booking during the wait: the second If will now read "booked" from the row, so the run becomes C
        cur.booked = true; cur.rid = 'C'; cur.flash = fmt(T.run_changed, { run: T.run_C });
        go(steps().findIndex((x) => x.app === 'calendar') + 1);
        return;
      }
      const S = steps(), s = S[cur.step - 1];
      if (s && s.app === 'calendar') { if (cur.mode === 'try') go(cur.step + 1); return; }
      const at = S.findIndex((x) => x.app === 'calendar');
      if (at > -1 && cur.mode === 'show') go(at + 1);
    }

    /* ---------- what each app window shows ---------- */
    function openStep(s, S, fromDock) {
      const w = win(s.app, appName(s.app));
      if (cur.id === 'lead-scoring') leadWindow(w, s, S); else mornWindow(w, s, S);
      if (!fromDock) w.node.classList.add('ow-flash'), setTimeout(() => w.node.classList.remove('ow-flash'), 400);
      raise(s.app);
    }
    function leadWindow(w, s, S) {
      if (s.app === 'form') {
        if (!w.body.contains(leadBox)) { w.onClose = homeLead; w.body.textContent = ''; w.body.appendChild(el('p', { class: 'ow-urlbar' }, 'example.com/contact')); w.body.appendChild(leadBox); }
        return;
      }
      if (s.app === 'n8n') { n8nWindow(w, s, S); return; }
      if (s.app === 'slack') { slackWindow(w, s, S); return; }
      if (s.app === 'calendar') { calWindow(w, s, S); return; }
      if (s.app === 'sheets') { sheetsWindow(w, s, S); return; }
      if (s.app === 'gmail') { gmailWindow(w, s, S); return; }
    }
    /* ---------- the apps, as they look ---------- */
    // History is only the other two stored samples' own runs; the lead on screen never appears in it.
    function pastRuns(app) {
      const mine = cur.mode === 'try' ? leadBox.sample() : F.lead.runs[cur.rid].sample;
      return Object.entries(F.lead.runs).filter(([, sp]) => sp.sample !== mine).flatMap(([rid]) => F.lead.static[rid].filter((a) => a.app === app));
    }
    const upTo = (S, app) => (cur.mode === 'explore' ? S : S.slice(0, cur.step)).filter((x) => x.app === app);
    function slackWindow(w, s, S) {
      w.body.textContent = '';
      const chans = [...new Set(Object.values(F.lead.nodes).filter((n) => n.app === 'slack').map((n) => n.params.channelId.value))];
      const box = el('div', { class: 'sk' });
      const rail = el('div', { class: 'sk-rail', 'aria-hidden': 'true' });
      rail.appendChild(el('span', { class: 'sk-ws' }, T.sk_workspace[0]));
      const ICON = ['M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', 'M4 5h16v11H8l-4 4z', 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0', 'M5 12h.01M12 12h.01M19 12h.01'];
      ['sk_home', 'sk_dms', 'sk_activity', 'sk_more'].forEach((k, i) => {
        const r = el('span', { class: 'sk-ri' + (i ? '' : ' sk-on') }), ic = el('i');
        ic.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + ICON[i] + '"/></svg>';  // fixed markup, no data
        r.append(ic, el('b', {}, T[k])); rail.appendChild(r);
      });
      const side = el('nav', { class: 'sk-side', 'aria-label': T.sk_channels });
      side.append(el('p', { class: 'sk-wsname' }, T.sk_workspace), el('p', { class: 'sk-sec' }, T.sk_channels));
      const ul = el('ul'); chans.forEach((c, i) => ul.appendChild(el('li', { class: i ? '' : 'sk-cur' }, c))); side.appendChild(ul);
      const main = el('section', { class: 'sk-main', 'aria-label': chans[0] });
      main.appendChild(el('p', { class: 'sk-head' }, chans[0]));
      main.appendChild(el('p', { class: 'ow-banner' }, T.not_posted));
      const list = el('ol', { class: 'sk-msgs', tabindex: '0', 'aria-label': chans[0] });  // it scrolls, so keyboard users can reach it
      const msg = (a, old) => {
        const li = el('li', { class: 'sk-msg' + (old ? ' sk-old' : ''), 'data-step': old ? '' : String(a.step) });
        const av = el('span', { class: 'sk-av', 'aria-hidden': 'true' }, 'n8n');
        const who = el('p', { class: 'sk-who' }); who.append(el('b', {}, T.sk_bot), el('span', { class: 'sk-app' }, T.sk_app_tag));
        if (old) who.appendChild(el('span', { class: 'sk-sample' }, T.sample_tag));
        const body = el('div'); body.append(who, el('p', { class: 'sk-text' }, a.text.split('+-').join('-')));
        li.append(av, body); return li;
      };
      const past = pastRuns('slack'), mine = upTo(S, 'slack');
      const day = (t) => { const li = el('li', { class: 'sk-day' }); li.appendChild(el('span', {}, t)); list.appendChild(li); };  // Slack-style divider keeps the runs in order
      if (past.length) { day(T.sk_earlier); past.forEach((a) => list.appendChild(msg(a, true))); }
      if (mine.length) { if (past.length) day(T.sk_this); mine.forEach((x) => list.appendChild(msg(x.art, false))); }
      main.append(list, el('p', { class: 'sk-composer', 'aria-label': T.sk_composer }, T.sk_composer));
      box.append(rail, side, main); w.body.appendChild(box);
      list.lastChild && list.lastChild.scrollIntoView({ block: 'nearest' });
    }
    const colLetter = (i) => String.fromCharCode(65 + i);
    function freeze(grid, n) {  // like a spreadsheet app's frozen columns: the first n cells of each row stay put while the grid scrolls sideways
      let w = 0;
      grid.querySelectorAll('tr').forEach((tr) => {
        let left = 0;
        const cells = [...tr.children].slice(0, n);
        cells.forEach((c) => { c.classList.remove('gs-frz', 'gs-frz-edge'); c.style.left = ''; });  // measure the plain layout each time: the window may have changed size since
        const at = cells.map((c) => [c.offsetLeft - cells[0].offsetLeft, c.offsetWidth]);
        cells.forEach((c, i) => { c.style.left = at[i][0] + 'px'; c.classList.add('gs-frz'); if (i === n - 1) c.classList.add('gs-frz-edge'); left = at[i][0] + at[i][1]; });
        w = Math.max(w, left);
      });
      return w;
    }
    function sheetsWindow(w, s, S) {
      w.body.textContent = '';
      const cols = F.lead.columns;
      const a = s.art.row ? s.art : Object.assign({}, [...S.slice(0, S.indexOf(s))].reverse().find((x) => x.app === 'sheets' && x.art.row).art, { changed: [] });
      const finished = pastRuns('sheets').reduce((acc, x) => { acc[x.row.email] = x.row; return acc; }, {});  // each other sample's last row
      const rows = [...Object.values(finished), a.row];
      const box = el('div', { class: 'gs' });
      const bar = el('div', { class: 'gs-bar' });
      bar.append(el('span', { class: 'gs-doc' }, a.tab), el('span', { class: 'gs-note' }, fmt(T.gs_one_record, { n: F.lead.sheet_nodes })));
      const first = a.changed.length ? cols.indexOf(a.changed[0]) : 0, here = rows.length + 1;
      const fx = el('div', { class: 'gs-fx' });
      fx.append(el('span', { class: 'gs-name' }, colLetter(first) + here), el('span', { class: 'gs-fxl', 'aria-hidden': 'true' }, T.gs_fx),
        el('span', { class: 'gs-fxv' }, String(a.row[cols[first]] === undefined ? '' : a.row[cols[first]])));
      const grid = el('div', { class: 'ow-grid gs-grid', role: 'region', tabindex: '0', 'aria-label': a.tab });
      const table = el('table'), thead = el('thead'), tbody = el('tbody');
      const letters = el('tr', { class: 'gs-letters' }); letters.appendChild(el('th', { class: 'gs-corner', 'aria-hidden': 'true' }));
      cols.forEach((c, i) => letters.appendChild(el('th', { scope: 'col', 'aria-hidden': 'true' }, colLetter(i))));
      const head = el('tr', { class: 'gs-head' }); head.appendChild(el('th', { class: 'gs-rn' }, '1'));
      cols.forEach((c) => head.appendChild(el('th', { scope: 'col' }, c)));
      thead.append(letters, head);
      const d = (v, k) => { v = v === undefined || v === null ? '' : String(v); return (k === 'name' || k === 'email') && !v.trim() ? T.not_given : v.replace(/https?:\/\/\S+/g, T.booking_link).split('+-').join('-'); };
      rows.forEach((r, i) => {
        const cur = i === rows.length - 1;
        const tr = el('tr', cur ? { 'data-current': '' } : { class: 'gs-old' });
        tr.appendChild(el('th', { class: 'gs-rn', scope: 'row' }, String(i + 2)));
        cols.forEach((c, j) => tr.appendChild(el('td', { 'data-col': c, class: (cur && a.changed.includes(c) ? 'ow-new' : '') + (cur && j === first && a.changed.length ? ' gs-sel' : '') }, d(r[c], c))));
        tbody.appendChild(tr);
      });
      table.append(thead, tbody); grid.appendChild(table);
      const tabs = el('div', { class: 'gs-tabs' }); tabs.append(el('span', { class: 'gs-plus', 'aria-hidden': 'true' }, '+'), el('span', { class: 'gs-tab' }, a.tab));
      box.append(bar, fx, grid, tabs); w.body.appendChild(box);
      const sel = grid.querySelector('.gs-sel') || grid.querySelector('tr[data-current] .ow-new');
      const go = () => { const fw = freeze(grid, 2 + cols.indexOf('name')); if (sel) grid.scrollLeft = Math.max(0, sel.offsetLeft - fw - (grid.clientWidth - fw) / 2 + sel.offsetWidth / 2); };  // row number, then columns up to the name
      go(); requestAnimationFrame(go);
    }
    function gmailWindow(w, s, S) {
      w.body.textContent = '';
      const mine = upTo(S, 'gmail'), past = pastRuns('gmail');
      const box = el('div', { class: 'gm' });
      const top = el('div', { class: 'gm-top' }); top.appendChild(el('span', { class: 'gm-search' }, T.gm_search));
      const nav = el('div', { class: 'gm-nav' });
      nav.append(el('span', { class: 'gm-compose' }, T.gm_compose), el('span', { class: 'gm-label gm-on' }, T.gm_label));
      const listBox = el('section', { class: 'gm-list', 'aria-label': T.gm_label });
      listBox.appendChild(el('p', { class: 'ow-banner' }, T.not_sent));
      const ul = el('ul');
      const read = el('article', { class: 'gm-read' });
      const firstGmail = S.find((x) => x.app === 'gmail');
      const showMail = (a, step) => {
        read.textContent = '';
        read.appendChild(el('h4', { class: 'gm-subj' }, a.subject));
        read.appendChild(el('p', { class: 'gm-meta' }, fmt(T.gm_to, { to: a.to || T.not_given })));
        const bodyEl = el('div', { class: 'gm-body' });
        a.body.split('\n\n').forEach((para) => {
          const p = el('p');
          const linkable = step && step === firstGmail && S.some((x) => x.app === 'calendar' || F.lead.nodes[x.node].type.endsWith('.wait'));
          const txt = para.replace(/https?:\/\/\S+/g, T.booking_link);
          if (linkable && txt.includes(T.booking_link)) {
            const [x, y] = txt.split(T.booking_link);
            const btn = el('button', { type: 'button', class: 'ow-linkbtn', 'data-book': '' }, T.booking_link);
            btn.addEventListener('click', () => openBooking(S)); p.append(x, btn, y);
          } else p.textContent = txt;
          bodyEl.appendChild(p);
        });
        read.appendChild(bodyEl);
        ul.querySelectorAll('button').forEach((b) => b.setAttribute('aria-current', b._a === a ? 'true' : 'false'));
      };
      const row = (a, step, old) => {
        const li = el('li'); const b = el('button', { type: 'button', class: 'gm-row' + (old ? ' gm-old' : '') }); b._a = a;
        b.append(el('span', { class: 'gm-to' }, a.to || T.not_given), el('span', { class: 'gm-sub' }, a.subject), el('span', { class: 'gm-snip' }, a.body.split('\n')[0]));
        if (old) b.appendChild(el('span', { class: 'sk-sample' }, T.sample_tag));
        b.addEventListener('click', () => showMail(a, step));
        li.appendChild(b); ul.appendChild(li);
      };
      [...mine].reverse().forEach((x) => row(x.art, x, false));
      past.forEach((a) => row(a, null, true));
      listBox.appendChild(ul);
      box.append(top, nav, listBox, read); w.body.appendChild(box);
      const cur = mine.find((x) => x === s) || mine[mine.length - 1];
      showMail(cur ? cur.art : s.art, cur || s);
    }
    function calWindow(w, s, S) {
      w.body.textContent = '';
      const slots = F.lead.cal_slots, at = S.indexOf(s) + 1;
      const booked = cur.mode === 'explore' || cur.step > at || (cur.mode === 'show' && cur.step === at);
      const pick = booked ? (cur.mode === 'try' && cur.slot !== undefined ? cur.slot : F.lead.cal_show_slot) : null;
      const pad = (n) => String(n).padStart(2, '0');
      const box = el('div', { class: 'gc' });
      const tabs = el('div', { class: 'gc-tabs', role: 'tablist', 'aria-label': T.cal_page });
      const pageP = el('div', { class: 'gc-page', role: 'tabpanel', id: 'gc-p1', 'aria-labelledby': 'gc-t1' });
      const weekP = el('div', { class: 'gc-week', role: 'tabpanel', id: 'gc-p2', 'aria-labelledby': 'gc-t2' });
      const tab = (id, label, panel, on) => { const b = el('button', { type: 'button', role: 'tab', id, 'aria-selected': on ? 'true' : 'false', 'aria-controls': panel.id }, label); b.addEventListener('click', () => show2(b)); return b; };
      const t1 = tab('gc-t1', T.gc_booking_tab, pageP, !booked), t2 = tab('gc-t2', T.gc_week_tab, weekP, booked);
      function show2(b) { [t1, t2].forEach((x) => x.setAttribute('aria-selected', x === b ? 'true' : 'false')); pageP.hidden = b !== t1; weekP.hidden = b !== t2; }
      tabs.append(t1, t2);
      // booking page
      const card = el('div', { class: 'gc-card' });
      card.append(el('p', { class: 'gc-title' }, s.art.title), el('p', { class: 'gc-sub' }, T.gc_pick));
      const cols = el('div', { class: 'gc-cols' });
      slots.forEach((sl, i) => {
        const col = el('div', { class: 'gc-col' });
        col.appendChild(el('p', { class: 'gc-day' }, sl.day));
        const label = pad(sl.hour) + ':' + pad(sl.minute);
        if (cur.mode === 'try' && !booked) { const b = el('button', { type: 'button', class: 'gc-slot', 'data-slot': String(i) }, label); b.addEventListener('click', () => { cur.slot = i; book(); }); col.appendChild(b); }
        else col.appendChild(el('span', { class: 'gc-slot' + (i === pick ? ' gc-picked' : '') }, label));
        cols.appendChild(col);
      });
      pageP.append(card, cols, el('p', { class: 'gc-guest' }, T.cal_guest + ': ' + (s.art.guest || T.not_given)));
      if (booked) pageP.appendChild(el('p', { class: 'ow-booked' }, T.cal_booked));
      // week view: hour rows from the earliest to the latest stored slot, the event placed by its minutes
      const days = T.gc_days.split(' ');
      const h0 = Math.min(...slots.map((x) => x.hour)), h1 = Math.max(...slots.map((x) => x.hour)) + 1;
      const grid = el('div', { class: 'gc-grid', style: '--rows:' + (h1 - h0) });
      grid.appendChild(el('span', { class: 'gc-corner' }));
      days.forEach((d) => grid.appendChild(el('span', { class: 'gc-dh' }, d)));
      for (let h = h0; h < h1; h++) { grid.appendChild(el('span', { class: 'gc-hr' }, pad(h) + ':00')); days.forEach(() => grid.appendChild(el('span', { class: 'gc-cell' }))); }
      if (pick !== null) {
        const sl = slots[pick], c = days.indexOf(sl.day);
        const ev = el('div', { class: 'gc-ev', 'data-slot': String(pick), style: '--c:' + (c + 2) + ';--r:' + (sl.hour - h0 + 2) + ';--m:' + sl.minute });
        ev.append(el('b', {}, s.art.title), el('span', {}, fmt(T.gc_booked_by, { guest: s.art.guest || T.not_given })));
        grid.appendChild(ev);
      } else weekP.appendChild(el('p', { class: 'gc-empty' }, T.gc_empty));
      weekP.prepend(grid);
      box.append(tabs, pageP, weekP); w.body.appendChild(box);
      show2(booked ? t2 : t1);
    }
    function openBooking(S) {
      const cal = S.find((x) => x.app === 'calendar');
      if (cur.mode === 'try' && cur.rid === 'B') { book(); return; }
      if (cal) { const w = win('calendar', appName('calendar')); leadWindow(w, cal, S); raise('calendar'); w.node.querySelector('h3').focus(); }
    }
    function n8nWindow(w, s, S) {
      w.body.textContent = '';
      const box = el('div', { class: 'ow-n8n' });
      const ul = el('ol', { class: 'ow-nodes', 'aria-label': T.steps_h });
      const panelBox = el('div', { class: 'ow-panelbox' });
      const pick = (x) => {
        ul.querySelectorAll('button').forEach((b) => b.setAttribute('aria-current', b.dataset.n === String(S.indexOf(x)) ? 'true' : 'false'));
        panelBox.innerHTML = x.app === 'n8n' ? R.artHTML(x.art, T, F.lead.columns, F.lead.panels) : F.lead.panels[x.node];
      };
      S.forEach((x, i) => {
        const li = el('li', { class: i + 1 < cur.step || cur.mode === 'explore' ? 'ow-done' : i + 1 === cur.step ? 'ow-now' : '' });
        const b = el('button', { type: 'button', 'data-n': String(i) }, x.node + ' (' + F.lead.types[x.node] + ')');
        b.addEventListener('click', () => pick(x));
        b.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const bs = [...ul.querySelectorAll('button')]; const j = bs.indexOf(b) + (e.key === 'ArrowDown' ? 1 : -1); if (bs[j]) bs[j].focus(); } });
        li.appendChild(b); ul.appendChild(li);
      });
      // canvas: every working node at its position in workflow.json, links drawn from connections
      const tabs = el('div', { class: 'n8-tabs', role: 'tablist', 'aria-label': T.steps_h });
      const canvasP = el('div', { class: 'n8-canvasp', role: 'tabpanel', id: 'n8-p1', 'aria-labelledby': 'n8-t1' });
      const listP = el('div', { class: 'n8-listp', role: 'tabpanel', id: 'n8-p2', 'aria-labelledby': 'n8-t2', hidden: '' });
      const t1 = el('button', { type: 'button', role: 'tab', id: 'n8-t1', 'aria-selected': 'true', 'aria-controls': 'n8-p1' }, T.canvas_tab);
      const t2 = el('button', { type: 'button', role: 'tab', id: 'n8-t2', 'aria-selected': 'false', 'aria-controls': 'n8-p2' }, T.list_tab);
      const show2 = (b) => { [t1, t2].forEach((x) => x.setAttribute('aria-selected', x === b ? 'true' : 'false')); canvasP.hidden = b !== t1; listP.hidden = b !== t2; };
      t1.addEventListener('click', () => show2(t1)); t2.addEventListener('click', () => show2(t2));
      tabs.append(t1, t2);
      const names = Object.keys(F.lead.nodes), inRun = new Set(S.map((x) => x.node));
      const xs = names.map((n) => F.lead.nodes[n].pos[0]), ys = names.map((n) => F.lead.nodes[n].pos[1]);
      const X = (n) => (F.lead.nodes[n].pos[0] - Math.min(...xs)) * 150 / 220 + 16, Y = (n) => (F.lead.nodes[n].pos[1] - Math.min(...ys)) * 0.62 + 16;
      const cw = Math.max(...names.map(X)) + 150, ch = Math.max(...names.map(Y)) + 70;
      const region = el('div', { class: 'n8-canvas', role: 'region', tabindex: '0', 'aria-label': T.canvas_tab });
      const plane = el('div', { class: 'n8-plane', style: 'width:' + cw + 'px;height:' + ch + 'px' });
      const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('width', cw); svg.setAttribute('height', ch); svg.setAttribute('aria-hidden', 'true'); svg.classList.add('n8-links');
      F.lead.links.forEach(([a, b]) => {
        const x1 = X(a) + 126, y1 = Y(a) + 22, x2 = X(b), y2 = Y(b) + 22, m = (x1 + x2) / 2;
        const path = document.createElementNS(NS, 'path');
        path.setAttribute('d', 'M' + x1 + ' ' + y1 + ' C' + m + ' ' + y1 + ' ' + m + ' ' + y2 + ' ' + x2 + ' ' + y2);
        if (inRun.has(a) && inRun.has(b)) path.classList.add('n8-on');
        svg.appendChild(path);
      });
      plane.appendChild(svg);
      let curBtn = null;
      names.forEach((n) => {
        const i = S.findIndex((x) => x.node === n), off = i < 0;
        const cls = 'n8-node' + (off ? ' ow-off' : (i + 1 < cur.step || cur.mode === 'explore') ? ' ow-done' : i + 1 === cur.step ? ' ow-now' : '');
        const b = el('button', { type: 'button', class: cls, style: 'left:' + X(n) + 'px;top:' + Y(n) + 'px', 'data-node': n });
        b.append(el('span', { class: 'n8-name' }, n), el('span', { class: 'n8-type' }, off ? F.lead.types[n] + ' · ' + T.off_run : F.lead.types[n]));
        b.addEventListener('click', () => { plane.querySelectorAll('.n8-node').forEach((x) => x.setAttribute('aria-current', x === b ? 'true' : 'false')); pick(off ? { node: n, app: 'none' } : S[i]); });
        if (n === s.node) curBtn = b;
        plane.appendChild(b);
      });
      region.appendChild(plane); canvasP.appendChild(region);
      listP.appendChild(ul);
      box.classList.add('n8-box');
      box.append(tabs, canvasP, listP, panelBox); w.body.appendChild(box);
      pick(s);
      const toResult = () => {  // the score, its reasons or the decision in view, from the heading above it
        const r = panelBox.querySelector('.ow-result'), art = panelBox.firstElementChild; if (!r || !art) return;
        art.style.paddingBottom = '';
        const y = (e) => e.getBoundingClientRect().top - panelBox.getBoundingClientRect().top + panelBox.scrollTop - 8;
        const all = [...panelBox.querySelectorAll('.ow-k, h4, dt')], hs = all.filter((h) => h.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING);
        let want = y(hs.length ? hs[hs.length - 1] : r);
        const max = panelBox.scrollHeight - panelBox.clientHeight;
        if (want > max) {  // the panel cannot scroll that far: stop on the first heading below the limit, never mid-line
          const h = all.find((x) => y(x) >= max); if (h) want = y(h);
          if (want > max) art.style.paddingBottom = (parseFloat(getComputedStyle(art).paddingBottom) + want - max) + 'px';
        }
        panelBox.scrollTop = want;
      };
      toResult(); requestAnimationFrame(toResult);
      if (curBtn) { curBtn.setAttribute('aria-current', 'true'); const centre = () => { region.scrollLeft = Math.max(0, curBtn.offsetLeft - region.clientWidth / 2 + 63); region.scrollTop = Math.max(0, curBtn.offsetTop - region.clientHeight / 2 + 22); }; centre(); requestAnimationFrame(centre); }
    }
    function filesWindow() {
      const w = win('files', appName('files'));
      w.body.textContent = '';
      const box = el('div', { class: 'fl' });
      box.append(el('p', { class: 'fl-path' }, T.files_title), el('p', { class: 'ow-fine' }, T.files_note));
      const ul = el('ul', { class: 'fl-list' });
      F.lead.files.forEach((f) => {
        const li = el('li');
        const name = f.href ? el('a', { href: f.href, target: '_blank', rel: 'noopener' }, f.name) : el('span', { class: 'fl-dir' }, f.name);
        li.append(name, el('span', { class: 'fl-cap' }, f.caption));
        ul.appendChild(li);
      });
      box.appendChild(ul); w.body.appendChild(box);
      raise('files');
    }
    function mornWindow(w, s) {
      const i = mornSteps.indexOf(s);
      if (s.app === 'terminal') { termWindow(w); return; }
      if (s.app === 'registers') {
        termWindow(win('terminal', appName('terminal')));
        regWindow(w, s.art);
        return;
      }
      w.body.textContent = ''; w.body.appendChild(s.art.cloneNode(true));
    }
    function termWindow(w) {
      const upto = cur.mode === 'explore' ? F.morning.checks.length : Math.min(cur.step - 1, F.morning.checks.length);
      w.body.textContent = '';
      const lines = [...F.morning.head];
      F.morning.checks.slice(0, upto).forEach((c) => { lines.push(c.n + '. ' + c.title + ': ' + c.count); c.lines.forEach((l) => lines.push('   - ' + l)); });
      const pre = el('pre', { class: 'ow-term' });
      lines.forEach((l) => pre.appendChild(el('span', {}, l)));
      w.body.append(el('p', { class: 'ow-tag' }, T.term_tag), pre);
    }
    function regWindow(w, art) {
      const regs = REGS;
      if (!w.body.contains(regs)) {
        w.onClose = homeRegs;
        w.body.textContent = ''; w.body.appendChild(regs);
        const secs = [...regs.querySelectorAll('.ow-reg')];
        const tl = el('div', { class: 'ow-regtabs', role: 'tablist', 'aria-label': T.sheet_tab });
        secs.forEach((sec, k) => {
          const b = el('button', { type: 'button', role: 'tab', 'aria-selected': 'false', 'data-tab': sec.dataset.tab, id: 'owr-' + k }, sec.dataset.tab);
          sec.setAttribute('role', 'tabpanel'); sec.setAttribute('aria-labelledby', 'owr-' + k);
          b.addEventListener('click', () => openTab(regs, sec.dataset.tab));
          b.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const bs = [...tl.children], j = (bs.indexOf(b) + (e.key === 'ArrowRight' ? 1 : bs.length - 1)) % bs.length; bs[j].focus(); bs[j].click(); } });
          tl.appendChild(b);
        });
        regs.appendChild(tl);
      }
      const check = art && art.dataset.check;
      regs.querySelectorAll('.ow-legend, .ow-printed').forEach((x) => x.remove());
      if (check) {
        const c = F.morning.checks[Number(check) - 1], tabCols = c.reads[art.dataset.tab] || [];
        const lg = el('p', { class: 'ow-legend' }); lg.append(el('i', { class: 'ow-swatch' }), fmt(T.reads_mark, { n: check }) + ': ' + tabCols.join(', '));
        regs.appendChild(lg);
        if (c.lines.length) regs.appendChild(el('p', { class: 'ow-printed' }, c.lines[0]));
      }
      regs.querySelectorAll('.ow-hit').forEach((x) => x.classList.remove('ow-hit'));
      regs.querySelectorAll('th.ow-read').forEach((x) => x.classList.remove('ow-read'));
      if (check) {
        regs.querySelectorAll('th[data-reads]').forEach((th) => { if (th.dataset.reads.split(' ').includes(check)) th.classList.add('ow-read'); });
        openTab(regs, art.dataset.tab);
        if (art.dataset.row) { const tr = regs.querySelector('.ow-reg[data-tab="' + art.dataset.tab + '"] tr[data-row="' + art.dataset.row + '"]'); if (tr) tr.classList.add('ow-hit'); }
        const grid = regs.querySelector('.ow-reg[data-tab="' + art.dataset.tab + '"] .ow-grid'), reads = grid && [...grid.querySelectorAll('th.ow-read')];
        if (reads && reads.length) { const go = () => { const fw = freeze(grid, 1), last = reads[reads.length - 1]; grid.scrollLeft = Math.max(0, last.offsetLeft + last.offsetWidth - grid.clientWidth + 16); if (last.offsetLeft - grid.scrollLeft < fw) grid.scrollLeft = 0; }; go(); requestAnimationFrame(go); }  // the last column the check reads, in view
      } else openTab(regs, regs.querySelector('.ow-reg').dataset.tab);
    }
    function openTab(regs, tab) {
      regs.querySelectorAll('.ow-reg').forEach((sec) => { sec.hidden = sec.dataset.tab !== tab; });
      regs.querySelectorAll('.ow-regtabs [role="tab"]').forEach((b) => { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; });
    }

    /* ---------- swimlane: who does each step (from node type and recipient, computed at build) ---------- */
    function drawSwim(S, n) {
      swim.textContent = '';
      const lead = cur.id === 'lead-scoring';
      const lanes = lead ? F.lead.lanes[cur.rid] : S.map((x, i) => ({ does: 'script', hears: i === S.length - 1 ? 'team' : null }));
      const rows = lead ? ['lead', 'flow', 'team'] : ['script', 'team'];
      const name = { lead: T.lane_lead, flow: T.lane_flow, team: T.lane_team, script: T.lane_script };
      swim.appendChild(el('p', { class: 'ow-swimcap' }, lead ? F.lead.swim : F.morning.swim));
      const grid = el('div', { class: 'ow-swimgrid', style: '--cols:' + lanes.length, 'aria-hidden': 'true' });
      rows.forEach((r) => {
        grid.appendChild(el('span', { class: 'ow-lanename' }, name[r]));
        lanes.forEach((ln, i) => {
          const c = el('span', { class: 'ow-cell' + (i + 1 === n ? ' ow-curcol' : i + 1 < n ? ' ow-donecol' : '') });
          if (ln.does === r) c.appendChild(el('i', { class: 'ow-does' }));
          else if (ln.hears === r) c.appendChild(el('i', { class: 'ow-hears' }));
          grid.appendChild(c);
        });
      });
      const legend = el('p', { class: 'ow-swimkey' });
      legend.append(el('i', { class: 'ow-does' }), ' ' + T.lane_does + '   ', el('i', { class: 'ow-hears' }), ' ' + T.lane_hears);
      swim.append(grid, legend);
    }
    /* ---------- live walkthrough: a toast for mail and messages, a pointer that goes to the step ---------- */
    function toastFor(s) {
      screen.querySelectorAll('.ow-toast').forEach((x) => x.remove());
      if (cur.mode === 'explore' || !s.art || !['gmail', 'slack'].includes(s.app) || cur.id !== 'lead-scoring') return;
      const t = el('div', { class: 'ow-toast', 'aria-hidden': 'true', 'data-app': s.app });
      t.append(el('b', {}, appName(s.app)), el('span', {}, s.app === 'gmail' ? s.art.subject : s.art.channel), el('span', { class: 'ow-toastnote' }, s.app === 'gmail' ? T.not_sent : T.not_posted));
      screen.appendChild(t);
    }
    function pointTo(s, n) {
      clearTimeout(phaseTimer);
      const target = (n === 1 && cur.id === 'lead-scoring') ? leadBox.querySelector('.ow-send') : dock.querySelector('[data-app="' + s.app + '"]');
      if (!target) return;
      const sr = screen.getBoundingClientRect(), tr = target.getBoundingClientRect();
      pointer.style.left = (tr.left - sr.left + tr.width / 2) + 'px';
      pointer.style.top = Math.min(sr.height - 14, tr.top - sr.top + tr.height / 2) + 'px';
      if (reduce || still) { mac.dataset.phase = 'done'; return; }
      mac.dataset.phase = 'point';
      phaseTimer = setTimeout(() => { mac.dataset.phase = 'press'; phaseTimer = setTimeout(() => { mac.dataset.phase = 'done'; }, 220); }, 420);
    }

    /* ---------- the rail ---------- */
    function markTranscript(n) {
      const lis = railBox.querySelectorAll('.ow-transcript li');
      const listed = cur.id !== 'lead-scoring' || cur.rid === 'A';  // the video and its transcript follow run A
      lis.forEach((li) => li.classList.toggle('ow-now', listed && li.dataset.from && n >= Number(li.dataset.from) && n <= Number(li.dataset.to)));
    }
    function toggleFocus() {
      const on = !wrap.classList.contains('ow-focus');
      wrap.classList.toggle('ow-focus', on); focusBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    const first = items.find((x) => '#' + x.id === location.hash) || items[0];
    show(first.id, true);
    if (location.hash) requestAnimationFrame(() => scrollTo(0, 0));
    return {
      show,
      teardown() {
        stopPlay(); clearTimeout(phaseTimer); park(); clearInterval(timer); life.abort();
        document.removeEventListener('click', onDoc); document.removeEventListener('keydown', onKey);
        wrap.remove();
      },
    };
  }

  pick();
})();
