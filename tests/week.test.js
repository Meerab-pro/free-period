const test = require('node:test');
const assert = require('node:assert');
const W = require('../js/week.js');

// helpers: mark a person busy from one time to another on a day
const H = (h, m) => ((h - W.START_HOUR) * 60 + (m || 0)) / W.SLOT_MINUTES;
function person(name, busyRanges) {
  const b = W.emptyWeek();
  for (const [day, fromH, toH] of (busyRanges || [])) {
    for (let s = H(fromH); s < H(toH); s++) b[W.slotIndex(day, s)] = 1;
  }
  return W.makePerson(name, b);
}

// ---------- the grid itself ----------

test('the week is 7 days of half hours from 07:00 to 22:00', () => {
  assert.strictEqual(W.DAYS.length, 7);
  assert.strictEqual(W.SLOTS_PER_DAY, 30);
  assert.strictEqual(W.TOTAL_SLOTS, 210);
  assert.strictEqual(W.slotLabel(0), '07:00');
  assert.strictEqual(W.slotLabel(1), '07:30');
  assert.strictEqual(W.slotLabel(W.SLOTS_PER_DAY - 1), '21:30');
  assert.strictEqual(W.slotEndLabel(W.SLOTS_PER_DAY - 1), '22:00');
});

test('a time outside the grid is refused, not clamped', () => {
  assert.throws(() => W.slotIndex(-1, 0), /no such day/);
  assert.throws(() => W.slotIndex(7, 0), /no such day/);
  assert.throws(() => W.slotIndex(0, -1), /no such time/);
  assert.throws(() => W.slotIndex(0, W.SLOTS_PER_DAY), /no such time/);
  assert.throws(() => W.slotIndex(0.5, 0), /no such day/);
});

test('a week of the wrong size is refused', () => {
  assert.throws(() => W.makePerson('x', new Uint8Array(5)), /210 slots/);
});

test('somebody with no name is still somebody', () => {
  assert.strictEqual(W.makePerson('   ').name, 'Someone');
  assert.strictEqual(W.makePerson(null).name, 'Someone');
});

test('a very long name is cut, not rejected', () => {
  const p = W.makePerson('x'.repeat(100));
  assert.strictEqual(p.name.length, W.MAX_NAME);
});

// ---------- the link ----------

test('a week survives the round trip through a link', () => {
  const a = person('Ayesha', [[0, 9, 12], [2, 14, 15.5]]);
  const back = W.decodeGroup(W.encodeGroup([a]));
  assert.strictEqual(back.length, 1);
  assert.strictEqual(back[0].name, 'Ayesha');
  assert.deepStrictEqual(Array.from(back[0].busy), Array.from(a.busy));
});

test('a whole group survives, in order', () => {
  const g = [person('A', [[0, 9, 10]]), person('B', [[1, 11, 13]]), person('C', [])];
  const back = W.decodeGroup(W.encodeGroup(g));
  assert.deepStrictEqual(back.map(p => p.name), ['A', 'B', 'C']);
  assert.deepStrictEqual(Array.from(back[1].busy), Array.from(g[1].busy));
});

test('names with awkward characters survive', () => {
  for (const n of ['Ali & Sam', 'a.b~c', 'José', 'tilde~in~name', '100% busy']) {
    const back = W.decodeGroup(W.encodeGroup([person(n, [[0, 8, 9]])]));
    assert.strictEqual(back[0].name, n.slice(0, W.MAX_NAME), n);
  }
});

test('a link is short enough to actually send', () => {
  const g = [];
  for (let i = 0; i < 5; i++) g.push(person('Person ' + i, [[i % 7, 9, 15]]));
  assert.ok(W.encodeGroup(g).length < 500, W.encodeGroup(g).length + ' characters');
});

test('a damaged link gives nothing rather than something wrong', () => {
  assert.deepStrictEqual(W.decodeGroup('not a link'), []);
  assert.deepStrictEqual(W.decodeGroup(''), []);
  assert.deepStrictEqual(W.decodeGroup('v2.Ayesha~AAAA'), []);
  assert.deepStrictEqual(W.decodeGroup(null), []);
  assert.deepStrictEqual(W.decodeGroup('v1.noTildeHere'), []);
  assert.deepStrictEqual(W.decodeGroup('v1.Short~AAA'), []);   // too few bytes
});

test('one damaged person does not take the rest of the group down', () => {
  const good = W.encodeGroup([person('A', [[0, 9, 10]]), person('B', [[1, 9, 10]])]);
  const broken = good.replace('v1.', 'v1.Bad~zz.');
  const back = W.decodeGroup(broken);
  assert.deepStrictEqual(back.map(p => p.name), ['A', 'B']);
});

test('a link cannot smuggle in more people than allowed', () => {
  const many = [];
  for (let i = 0; i < 40; i++) many.push(person('P' + i, []));
  assert.strictEqual(W.decodeGroup(W.encodeGroup(many)).length, W.MAX_PEOPLE);
});

// ---------- finding the time ----------

test('two people free at the same time get told so', () => {
  // both busy 09:00-12:00 Monday, free after
  const g = [person('A', [[0, 9, 12]]), person('B', [[0, 9, 12]])];
  const r = W.bestTimes(g, { limit: 20 });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.kind, 'everyone');
  // Monday is split either side of 09:00-12:00, and the whole free days rank
  // above it, so it sits further down the list rather than at the top.
  const mon = r.best.filter(b => b.day === 0);
  assert.strictEqual(mon.length, 2, 'Monday should have a morning and an afternoon block');
  assert.strictEqual(mon[0].worksForEveryone, true);
  assert.ok(mon.some(b => b.startLabel === '12:00' && b.endLabel === '22:00'));
});

test('the block it reports really is free for everyone', () => {
  const g = [person('A', [[2, 9, 11], [2, 13, 14]]), person('B', [[2, 10, 12]])];
  const r = W.bestTimes(g);
  for (const b of r.best) {
    for (let s = b.from; s < b.to; s++) {
      for (const p of g) {
        assert.strictEqual(p.busy[W.slotIndex(b.day, s)], 0,
          p.name + ' is busy inside a block said to be free');
      }
    }
  }
});

test('blocks never run across midnight into the next day', () => {
  const g = [person('A', []), person('B', [])];   // both free all week
  const r = W.bestTimes(g);
  for (const b of r.best) {
    assert.ok(b.to <= W.SLOTS_PER_DAY, 'a block ran past the end of a day');
    assert.ok(b.from >= 0);
  }
  // free all week should give one block per day, each the full day
  assert.strictEqual(r.count, 7);
  assert.strictEqual(r.best[0].slots, W.SLOTS_PER_DAY);
});

test('the list is in week order, and the longest is reported on its own', () => {
  const g = [person('A', [[0, 7, 20]]), person('B', [[0, 7, 20]])];  // Monday mostly gone
  const r = W.bestTimes(g, { limit: 20 });
  // the list people read runs through the week, soonest first
  for (let i = 1; i < r.best.length; i++) {
    const p = r.best[i - 1], q = r.best[i];
    assert.ok(p.day < q.day || (p.day === q.day && p.from <= q.from), 'out of week order');
  }
  // and the longest gap is still available, separately
  for (const b of r.best) assert.ok(r.longest.slots >= b.slots, 'longest is not the longest');
});

test('a block shorter than asked for is not offered', () => {
  // everyone free only 09:00-09:30 on Monday, busy the rest of the week
  const busyAll = [];
  for (let d = 0; d < 7; d++) busyAll.push([d, 7, 22]);
  const a = person('A', busyAll), b = person('B', busyAll);
  a.busy[W.slotIndex(0, H(9))] = 0;
  b.busy[W.slotIndex(0, H(9))] = 0;
  assert.strictEqual(W.bestTimes([a, b], { minSlots: 2 }).ok, false);
  assert.strictEqual(W.bestTimes([a, b], { minSlots: 1 }).ok, true);
});

// ---------- when it cannot answer ----------

test('one person is not a group, and it says so', () => {
  const r = W.bestTimes([person('A', [])]);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.why, 'only-one');
  assert.match(r.says, /not a group/);
  assert.strictEqual(r.best, undefined);
});

test('nobody at all is refused too', () => {
  const r = W.bestTimes([]);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.why, 'nobody');
  assert.strictEqual(r.best, undefined);
});

test('when no time works it says so and names who would have to move', () => {
  const everything = [];
  for (let d = 0; d < 7; d++) everything.push([d, 7, 22]);
  const a = person('Ali', everything);
  const b = person('Sam', []);                      // Sam is free always
  const r = W.bestTimes([a, b]);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.why, 'no-slot');
  assert.ok(r.nearly.length > 0, 'offered no near misses');
  for (const n of r.nearly) {
    assert.strictEqual(n.blockers.length, 1);
    assert.strictEqual(n.blockers[0].who, 'Ali');
    assert.ok(n.blockers[0].slots > 0);
  }
  assert.strictEqual(r.best, undefined, 'it offered a time anyway');
});

test('a near miss is never presented as working for everyone', () => {
  const everything = [];
  for (let d = 0; d < 7; d++) everything.push([d, 7, 22]);
  const r = W.bestTimes([person('Ali', everything), person('Sam', [])]);
  for (const n of r.nearly) assert.strictEqual(n.worksForEveryone, false);
});

test('with two people blocked, no near miss is offered', () => {
  const everything = [];
  for (let d = 0; d < 7; d++) everything.push([d, 7, 22]);
  const r = W.bestTimes([person('A', everything), person('B', everything), person('C', [])]);
  assert.strictEqual(r.ok, false);
  assert.deepStrictEqual(r.nearly, []);
});

test('it never claims more people than actually filled it in', () => {
  const g = [person('A', []), person('B', []), person('C', [])];
  assert.strictEqual(W.bestTimes(g).people, 3);
  assert.strictEqual(W.bestTimes([person('A', [])]).people, 1);
});

test('the same group always gets the same answer', () => {
  const g = [person('A', [[1, 9, 12]]), person('B', [[1, 13, 15]]), person('C', [[3, 8, 9]])];
  const one = W.bestTimes(g), two = W.bestTimes(g.slice());
  assert.deepStrictEqual(one.best.map(b => [b.day, b.from, b.to]),
                         two.best.map(b => [b.day, b.from, b.to]));
});

test('labels on a block read as a real time', () => {
  const g = [person('A', [[0, 7, 16]]), person('B', [[0, 7, 16]])];
  const mon = W.bestTimes(g, { limit: 20 }).best.find(b => b.day === 0);
  assert.strictEqual(mon.startLabel, '16:00');
  assert.strictEqual(mon.endLabel, '22:00');
  assert.strictEqual(mon.dayName, 'Mon');
  assert.strictEqual(mon.minutes, 360);
});

// ---------- how long do you need, and when is the soonest ----------

test('the headline is the earliest block that is long enough, not the longest', () => {
  // Monday afternoon free 2h; Sunday free all day. Longest is Sunday, soonest is Monday.
  const busy = [];
  for (let d = 0; d < 6; d++) busy.push([d, 7, 22]);        // Mon-Sat full
  const a = person('A', busy), b = person('B', busy);
  for (let s = H(14); s < H(16); s++) {                      // free Mon 14:00-16:00
    a.busy[W.slotIndex(0, s)] = 0; b.busy[W.slotIndex(0, s)] = 0;
  }
  const r = W.bestTimes([a, b], { minSlots: 2 });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.pick.dayName, 'Mon', 'headline should be the soonest that fits');
  assert.strictEqual(r.pick.startLabel, '14:00');
  assert.strictEqual(r.longest.dayName, 'Sun', 'the longest is still reported separately');
  assert.ok(r.longest.slots > r.pick.slots);
});

test('asking for longer rules out blocks that are too short', () => {
  const busy = [];
  for (let d = 0; d < 6; d++) busy.push([d, 7, 22]);
  const a = person('A', busy), b = person('B', busy);
  for (let s = H(14); s < H(16); s++) {                      // only a 2h gap on Monday
    a.busy[W.slotIndex(0, s)] = 0; b.busy[W.slotIndex(0, s)] = 0;
  }
  assert.strictEqual(W.bestTimes([a, b], { minSlots: 4 }).pick.dayName, 'Mon'); // 2h fits
  assert.strictEqual(W.bestTimes([a, b], { minSlots: 6 }).pick.dayName, 'Sun'); // 3h does not
});

test('the headline block is really long enough', () => {
  const g = [person('A', [[0, 9, 12]]), person('B', [[0, 13, 14]])];
  for (const need of [1, 2, 4, 6]) {
    const r = W.bestTimes(g, { minSlots: need });
    assert.ok(r.pick.slots >= need, 'offered a block shorter than asked for');
  }
});

test('soonest ordering is stable and really is in week order', () => {
  const g = [person('A', [[2, 9, 12]]), person('B', [[4, 13, 15]])];
  const r = W.bestTimes(g, { minSlots: 2, limit: 20 });
  for (let i = 1; i < r.best.length; i++) {
    const p = r.best[i - 1], q = r.best[i];
    assert.ok(p.day < q.day || (p.day === q.day && p.from <= q.from), 'out of week order');
  }
});

test('it reports back how long it was asked for', () => {
  const g = [person('A', []), person('B', [])];
  assert.strictEqual(W.bestTimes(g, { minSlots: 2 }).needMinutes, 60);
  assert.strictEqual(W.bestTimes(g, { minSlots: 6 }).needMinutes, 180);
});
