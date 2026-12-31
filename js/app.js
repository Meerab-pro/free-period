// app.js — the screen. All the scheduling lives in week.js; this draws the
// grid, keeps the link in step with the group, and says what was found.

(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const gridEl = $('grid'), whoEl = $('who'), whoNote = $('who-note');
  const answerEl = $('answer'), answerHead = $('answer-head'), answerCard = $('answer-card');
  const nameEl = $('name'), saveEl = $('save');

  const esc = s => String(s).replace(/[&<>"]/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  let people = [];        // everyone whose week is in the link
  let mine = emptyWeek(); // the week being edited right now
  let myIndex = -1;       // where I already am in the group, or -1 if new
  let needSlots = 2;      // how long the meeting has to be: default an hour

  $('needs').addEventListener('click', e => {
    const b = e.target.closest('.pill');
    if (!b) return;
    needSlots = +b.dataset.slots;
    $('needs').querySelectorAll('.pill').forEach(x => x.classList.toggle('on', x === b));
    renderAnswer();
  });

  // ---------- the link ----------

  function readUrl() {
    const g = new URL(location.href).searchParams.get('g');
    people = g ? decodeGroup(g) : [];
    const savedName = safeGet('free-period-name');
    if (savedName) {
      nameEl.value = savedName;
      const at = people.findIndex(p => p.name === savedName);
      if (at >= 0) { myIndex = at; mine = Uint8Array.from(people[at].busy); }
    }
  }

  function writeUrl() {
    const u = new URL(location.href);
    if (people.length) u.searchParams.set('g', encodeGroup(people));
    else u.searchParams.delete('g');
    history.replaceState(null, '', u);
  }

  // localStorage can throw in a private window; a remembered name is a
  // convenience, never something the page depends on.
  function safeGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function safeSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* fine */ } }

  // ---------- the grid ----------

  const cells = [];
  function buildGrid() {
    const frag = document.createDocumentFragment();
    const corner = document.createElement('div');
    corner.className = 'gh';
    frag.appendChild(corner);
    for (const d of DAYS) {
      const h = document.createElement('div');
      h.className = 'gh'; h.textContent = d;
      frag.appendChild(h);
    }
    for (let s = 0; s < SLOTS_PER_DAY; s++) {
      const t = document.createElement('div');
      t.className = 'gt';
      t.textContent = (s % 2 === 0) ? slotLabel(s) : '';
      frag.appendChild(t);
      for (let d = 0; d < DAYS.length; d++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cell' + (s % 2 === 0 ? ' hour' : '');
        b.dataset.i = slotIndex(d, s);
        b.setAttribute('aria-pressed', 'false');
        b.setAttribute('aria-label', DAYS[d] + ' ' + slotLabel(s) + ' to ' + slotEndLabel(s));
        frag.appendChild(b);
        cells[slotIndex(d, s)] = b;
      }
    }
    gridEl.appendChild(frag);
  }

  function paintGrid() {
    for (let i = 0; i < TOTAL_SLOTS; i++) {
      const on = !!mine[i];
      cells[i].classList.toggle('on', on);
      cells[i].setAttribute('aria-pressed', String(on));
    }
  }

  function setSlot(i, on) {
    if (i < 0 || i >= TOTAL_SLOTS) return;
    mine[i] = on ? 1 : 0;
    cells[i].classList.toggle('on', on);
    cells[i].setAttribute('aria-pressed', String(on));
  }

  // Drag to paint. The first cell decides whether this drag is marking busy
  // or clearing, so dragging back over the same cells undoes rather than flickers.
  let painting = false, paintTo = true;
  function cellAt(x, y) {
    const el = document.elementFromPoint(x, y);
    return el && el.classList && el.classList.contains('cell') ? el : null;
  }
  gridEl.addEventListener('pointerdown', e => {
    const c = e.target.closest && e.target.closest('.cell');
    if (!c) return;
    e.preventDefault();
    painting = true;
    paintTo = !mine[+c.dataset.i];
    setSlot(+c.dataset.i, paintTo);
    if (gridEl.setPointerCapture) { try { gridEl.setPointerCapture(e.pointerId); } catch (x) {} }
  });
  gridEl.addEventListener('pointermove', e => {
    if (!painting) return;
    const c = cellAt(e.clientX, e.clientY);
    if (c) setSlot(+c.dataset.i, paintTo);
  });
  const stop = () => { painting = false; };
  gridEl.addEventListener('pointerup', stop);
  gridEl.addEventListener('pointercancel', stop);
  window.addEventListener('pointerup', stop);

  // Keyboard: space or enter on a cell toggles it, so the grid is usable
  // without a pointer at all.
  gridEl.addEventListener('keydown', e => {
    const c = e.target.closest && e.target.closest('.cell');
    if (!c) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      setSlot(+c.dataset.i, !mine[+c.dataset.i]);
    }
  });

  // ---------- saving yourself into the group ----------

  saveEl.addEventListener('click', () => {
    const name = nameEl.value.trim();
    if (!name) { nameEl.focus(); flash(nameEl); return; }
    safeSet('free-period-name', name);
    const me = makePerson(name, Uint8Array.from(mine));
    // A name identifies a person. Saving under a name already in the group
    // updates that person; a new name is a new person, even on the same
    // device — so two people can fill this in side by side.
    const at = people.findIndex(p => p.name === me.name);
    if (at >= 0) { people[at] = me; myIndex = at; }
    else if (people.length < MAX_PEOPLE) { people.push(me); myIndex = people.length - 1; }
    else { say('That group is full at ' + MAX_PEOPLE + ' people.'); return; }
    writeUrl();
    render();
  });

  function flash(el) {
    el.style.borderColor = 'var(--warn)';
    setTimeout(() => { el.style.borderColor = ''; }, 900);
  }
  function say(msg) {
    whoNote.textContent = msg;
  }

  $('copy').addEventListener('click', e => {
    const b = e.currentTarget;
    if (!people.length) { say('Add your week first, then there is something to send.'); return; }
    navigator.clipboard.writeText(location.href).then(
      () => { b.textContent = 'Link copied'; setTimeout(() => b.textContent = 'Copy the link for your group', 1800); },
      () => { b.textContent = 'Copy it from the address bar'; });
  });

  $('reset').addEventListener('click', () => {
    people = []; myIndex = -1; mine = emptyWeek();
    writeUrl(); paintGrid(); render();
  });

  // ---------- who is in ----------

  function renderWho() {
    if (!people.length) {
      whoEl.innerHTML = '<span class="chip">nobody yet</span>';
      whoNote.textContent = 'Put your own week in below, then send the link to your group.';
      return;
    }
    whoEl.innerHTML = people.map((p, i) =>
      '<span class="chip' + (i === myIndex ? ' mine' : '') + '">' + esc(p.name) +
      '<button type="button" data-rm="' + i + '" aria-label="Remove ' + esc(p.name) + '">&times;</button>' +
      '</span>').join('');
    whoEl.querySelectorAll('[data-rm]').forEach(b => {
      b.addEventListener('click', () => {
        const i = +b.dataset.rm;
        people.splice(i, 1);
        if (myIndex === i) myIndex = -1;
        else if (myIndex > i) myIndex--;
        writeUrl(); render();
      });
    });
    whoNote.textContent = people.length === 1
      ? 'One week in. Send the link on — the answer needs at least two.'
      : people.length + ' weeks in. Anyone who opens the link can add theirs.';
  }

  // ---------- the answer ----------

  function block(b) {
    return b.dayName + ' ' + b.startLabel + '–' + b.endLabel;
  }
  function hours(mins) {
    const h = Math.floor(mins / 60), m = mins % 60;
    return (h ? h + (h === 1 ? ' hour' : ' hours') : '') +
           (h && m ? ' ' : '') + (m ? m + ' min' : '');
  }

  function renderAnswer() {
    const r = bestTimes(people, { limit: 6, minSlots: needSlots });
    answerCard.classList.toggle('nobody', !r.ok);

    if (!r.ok && (r.why === 'nobody' || r.why === 'only-one')) {
      answerHead.textContent = 'Not yet';
      answerEl.innerHTML = '<p class="answer">' + esc(r.says) + '</p>';
      return;
    }

    if (!r.ok) {
      answerHead.textContent = 'No time works for everyone';
      let html = '<p class="answer">' + esc(r.says) + '</p>';
      if (r.nearly.length) {
        html += '<p class="sub">The closest you get, and who would have to move:</p><ul class="more">' +
          r.nearly.map(n => '<li><span class="when">' + esc(block(n)) +
            '</span><span class="len"><span class="blocker">' + esc(n.blockers[0].who) +
            '</span> is busy ' + hours(n.blockers[0].slots * SLOT_MINUTES) + ' of it</span></li>').join('') +
          '</ul>';
      } else {
        html += '<p class="sub">There is not even a block where only one of you is busy. ' +
                'I am not going to suggest one anyway.</p>';
      }
      answerEl.innerHTML = html;
      return;
    }

    const top = r.pick, rest = r.best.filter(b => b !== top);
    answerHead.textContent = 'All ' + r.people + ' of you are free';
    const longestNote = (r.longest && r.longest !== top)
      ? ' The longest gap you share is <b>' + esc(block(r.longest)) + '</b>, ' +
        hours(r.longest.minutes) + '.'
      : '';
    answerEl.innerHTML =
      '<p class="answer">' + esc(top.dayName) + ' ' + esc(top.startLabel) +
      ' <span class="to">–</span> ' + esc(top.endLabel) + '</p>' +
      '<p class="sub">The soonest ' +
      (r.needMinutes === 60 ? 'hour' : hours(r.needMinutes)) + ' all ' +
      r.people + ' of you can do' +
      (top.minutes > r.needMinutes ? ', and you have ' + hours(top.minutes) + ' there' : '') +
      '.' + longestNote + '</p>' +
      (rest.length ? '<ul class="more">' + rest.map(b =>
        '<li><span class="when">' + esc(block(b)) + '</span>' +
        '<span class="len">' + hours(b.minutes) + '</span></li>').join('') + '</ul>' : '');
  }

  function render() { renderWho(); renderAnswer(); }

  // ---------- start ----------

  buildGrid();
  readUrl();
  paintGrid();
  render();
  window.addEventListener('popstate', () => { readUrl(); paintGrid(); render(); });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
