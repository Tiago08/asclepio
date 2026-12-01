import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fitnessCalendar, fitnessWeek, withFitnessMark, withFitnessPlan, withFitnessPostponement
} from '../js/fitnessSchedule.js';

const monday = '2026-11-30';
const tuesday = '2026-12-01';
const wednesday = '2026-12-02';
const thursday = '2026-12-03';

const gym = { id: 'upper-a', type: 'gym', title: 'Upper A', details: 'Detalles externos' };
const home = { id: 'grip', type: 'casa', title: 'Agarre', details: 'Hand gripper · 3 × 6–8' };
const mobility = { id: 'monday-mobility', type: 'movilidad', title: '', details: 'Gemelos · 30 s/lado' };
const core = { id: 'core', type: 'core', title: '', details: 'Dead bug · 2 × 10/lado' };
const sundayMobility = { ...mobility, id: 'sunday-mobility', optional: true };
const week = [[gym, home, mobility], [core], [], [], [], [], [sundayMobility]];
const empty = () => ({ plan: [], history: {}, revision: 0 });
const plan = () => withFitnessPlan(empty(), monday, week);
const getDay = (state, date) => fitnessCalendar(state, date, date)[0];

test('starts on the actual weekday and keeps gym exercise details out of Fitness', () => {
  assert.deepEqual(fitnessCalendar(empty(), monday, tuesday), []);
  const state = withFitnessPlan(empty(), tuesday, week);
  assert.equal(getDay(state, tuesday).planDay, 1);
  assert.deepEqual(getDay(state, tuesday).blocks.map(block => block.id), [core.id]);
  assert.equal(fitnessWeek(state, tuesday)[0][0].details, '');
  assert.equal(getDay(state, '2026-12-06').blocks[0].optional, true);
});

test('rolls the weekly sequence after an unchecked gym and keeps the completed home block on Monday', () => {
  let state = withFitnessMark(plan(), monday, home.id, true);
  let [first, second] = fitnessCalendar(state, monday, tuesday);
  assert.equal(first.postponedTo, tuesday);
  assert.equal(first.blocks.find(block => block.id === home.id).done, true);
  assert.equal(second.scheduledFor, monday);
  assert.equal(second.postponed, false);
  assert.deepEqual(second.blocks.map(block => [block.id, block.moved]), [[gym.id, true], [mobility.id, true]]);

  state = withFitnessMark(state, tuesday, gym.id, true);
  assert.deepEqual(getDay(state, wednesday).blocks.map(block => block.id), [core.id]);
  assert.equal(getDay(state, thursday).planDay, 2);
});

test('retains independent completions across multiple days of postponement', () => {
  let state = withFitnessPostponement(plan(), monday, true);
  state = withFitnessMark(state, monday, home.id, true);
  state = withFitnessMark(state, tuesday, mobility.id, true);
  const [first, second, third] = fitnessCalendar(state, monday, wednesday);
  assert.equal(first.postponed, true);
  assert.equal(second.postponed, true);
  assert.deepEqual(third.blocks.map(block => block.id), [gym.id]);
  assert.equal(first.blocks.find(block => block.id === home.id).done, true);
  assert.equal(second.blocks.find(block => block.id === mobility.id).done, true);
});

test('allows undoing a postponement and marking gym complete on the same day', () => {
  let state = withFitnessPostponement(plan(), monday, true);
  assert.throws(() => withFitnessMark(state, monday, gym.id, true), /aplazamiento/);
  state = withFitnessPostponement(state, monday, false);
  state = withFitnessMark(state, monday, gym.id, true);
  assert.equal(getDay(state, monday).canPostpone, false);
  assert.equal(getDay(state, tuesday).scheduledFor, tuesday);
  assert.equal(withFitnessMark(state, monday, gym.id, true), state);
});

test('applies weekly edits tomorrow when today already has progress, preserving its report', () => {
  let state = withFitnessMark(plan(), monday, gym.id, true);
  const replacement = { ...core, title: 'Sesión nueva' };
  state = withFitnessPlan(state, monday, [[], [replacement], [], [], [], [], []]);
  assert.equal(fitnessWeek(state, monday)[1][0].title, replacement.title);
  assert.equal(getDay(state, monday).blocks.find(block => block.id === gym.id).done, true);
  assert.equal(getDay(state, tuesday).blocks[0].title, replacement.title);
});
