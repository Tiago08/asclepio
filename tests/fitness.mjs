import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  exerciseRows, fitnessCalendar, fitnessCardio, fitnessChange, fitnessGroup, fitnessWeek, gymWeek, withFitnessPlan, withGymWeek
} from '../js/fitnessSchedule.js';

const monday = '2026-11-30';
const tuesday = '2026-12-01';
const wednesday = '2026-12-02';
const friday = '2026-12-04';
const gym = (id, title) => ({ id, type: 'gym', title, details: 'Detalles externos' });
const home = { id: 'grip', type: 'casa', title: 'Agarre', details: 'Hand gripper · 3 × 6–8 · descanso 2 min' };
const mobility = { id: 'mobility', type: 'movilidad', title: '', details: 'Gemelos · 30 s/lado' };
const core = { id: 'core', type: 'core', title: '', details: 'Dead bug · 2 × 10/lado\nPress Pallof sentado · 3 × 10\nCardio continuo · 20 min' };
const cardio = { id: 'cardio', type: 'cardio', title: 'Cardio', details: '' };
const suspended = { id: 'paused', type: 'boxeo', title: 'Suspendido', suspended: true };
const week = [[gym('a','Upper A'), home, mobility], [core, suspended, mobility, cardio], [gym('b','Upper B')], [], [gym('c','Upper C'), core], [], []];
const plan = () => ({ plan: [{ date: monday, days: week }], schedule: [] });
const blocks = (state, date) => fitnessCalendar(state, date, date)[0].blocks;
const active = (state, date) => blocks(state, date).filter(block => block.status === 'scheduled');

function act(state, date, id, action, target) {
  const update = fitnessChange(state, { date, id: date + ':' + id, action, target, today: monday });
  const rows = update.rows.map(row => ({ ...row, done: update.completion?.id === row.id && update.completion.done }));
  return { ...state, schedule: [...state.schedule.filter(row => !rows.some(item => item.id === row.id)), ...rows] };
}

test('preserves the calendar on missed gym days and hides restricted details', () => {
  const state = plan();
  assert.deepEqual(active(state, tuesday).map(block => block.type), ['core', 'movilidad']);
  assert.deepEqual(fitnessWeek(state, monday)[1].map(block => block.type), ['core', 'movilidad']);
  assert.deepEqual(exerciseRows(gym('a', 'Upper A')), []);
  assert.deepEqual(exerciseRows({ ...core, type: 'cardio' }), []);
  assert.deepEqual(exerciseRows(core), [{ name: 'Dead bug', dose: '2 × 10/lado' }]);
  assert.deepEqual(exerciseRows(home), [{ name: 'Hand gripper', dose: '3 × 6–8 · descanso 2 min' }]);
  assert.equal(fitnessGroup({ type: 'casa', title: 'Recuperación' }), 'recovery');
});

test('hides a dated stand-alone cardio block without changing its completion record', () => {
  const state = plan();
  const saved = { id: 'cardio-older', block: cardio, original_date: monday, scheduled_date: monday,
    position: 1, status: 'scheduled', done: true };
  state.schedule.push(saved);
  assert.equal(blocks(state, monday).some(block => block.id === saved.id), false);
  assert.deepEqual(state.schedule, [saved]);
});

test('moving gym keeps order, the destination plan and completed blocks', () => {
  let state = act(plan(), monday, 'grip', 'done', true);
  state = act(state, monday, 'a', 'reschedule', friday);
  assert.deepEqual(active(state, friday).map(block => block.title || block.type), ['Upper A', 'Upper B', 'Upper C', 'core']);
  assert.equal(blocks(state, monday).find(block => block.type === 'gym').status, 'rescheduled');
  assert.equal(active(state, monday).find(block => block.type === 'casa').done, true);
  assert.deepEqual(active(state, wednesday), []);
  assert.deepEqual(active(state, '2026-12-07').map(block => block.type), ['gym','casa','movilidad']);
  assert.deepEqual(fitnessWeek(state, monday)[2].map(block => block.title), ['Upper B']);
});

test('flexible blocks move independently and mobility does not carry over', () => {
  let state = act(plan(), monday, 'grip', 'reschedule', tuesday);
  assert.deepEqual(active(state, tuesday).map(block => block.type), ['casa','core','movilidad']);
  assert.deepEqual(active(state, monday).map(block => block.type), ['gym','movilidad']);
  assert.throws(() => act(state, monday, 'mobility', 'reschedule', tuesday), /movilidad/);
  assert.throws(() => act(state, tuesday, 'core', 'done', true), /hoy/);
  state = act(state, monday, 'mobility', 'skip');
  assert.equal(blocks(state, monday).find(block => block.type === 'movilidad').status, 'skipped');
  assert.equal(active(state, tuesday).filter(block => block.type === 'movilidad').length, 1);
});

test('checking a moved activity counts on the destination date alone', () => {
  const state = act(plan(), monday, 'grip', 'reschedule', tuesday);
  const { rows, completion } = fitnessChange(state, {
    date: tuesday, id: monday + ':grip', action: 'done', target: true, today: tuesday
  });
  state.schedule = rows.map(row => ({ ...row, done: completion.done }));
  assert.equal(blocks(state, monday).find(block => block.id === completion.id).done, false);
  assert.equal(blocks(state, tuesday).find(block => block.id === completion.id).done, true);
});

test('editing the template is forward only and dated snapshots take precedence', () => {
  let state = act(plan(), monday, 'grip', 'done', true);
  state = act(state, monday, 'a', 'reschedule', friday);
  const edit = withFitnessPlan(state, monday, [[],[],[],[],[],[],[]]);
  assert.equal(edit.effective, tuesday);
  assert.equal(active({ ...state, plan: edit.plan }, monday).find(block => block.type === 'casa').done, true);
  assert.deepEqual(active({ ...state, plan: edit.plan }, friday).map(block => block.title), ['Upper A','Upper B']);
  assert.throws(() => act(state, monday, 'grip', 'skip'), /completado/);
});

test('reorganizes the remaining dates without editing the template or other activities', () => {
  const saturday = '2026-12-05', sunday = '2026-12-06';
  const abs = gym('abs','ABS + cardio largo');
  const saturdayBox = { id:'box', type:'boxeo', title:'Técnico' };
  const state = act(plan(), monday, 'grip', 'done', true);
  state.plan = [{ date:monday, days:[...week.slice(0,5), [abs, saturdayBox], [mobility]] }];
  const originalPlan = structuredClone(state.plan);
  const cardio = { modality:'Bicicleta estática', duration:'25–30 minutos', intensity:'Intensidad conversacional' };
  assert.deepEqual(gymWeek(state, friday).available, [friday,saturday,sunday]);
  const { rows } = withGymWeek(state, friday, [
    { id:monday+':a', target:friday }, { id:wednesday+':b', target:sunday },
    { id:friday+':c', target:'skip' }, { id:saturday+':abs', target:saturday, title:'ABS + cardio', cardio }
  ]);
  state.schedule.push(...rows);
  assert.deepEqual(state.plan, originalPlan);
  assert.equal(active(state, monday).find(block => block.type === 'casa').done, true);
  assert.deepEqual(active(state, friday).map(block => block.title || block.type), ['Upper A','core']);
  assert.deepEqual(active(state, saturday).map(block => block.title), ['ABS + cardio','Técnico']);
  assert.deepEqual(fitnessCardio(active(state, saturday)[0]), cardio);
  assert.deepEqual(active(state, sunday).map(block => block.title || block.type), ['Upper B','movilidad']);
  assert.deepEqual(active(state, '2026-12-07').map(block => block.title || block.type), ['Upper A','Agarre','movilidad']);
  assert.throws(() => withGymWeek(state, friday, [{ id:saturday+':abs', target:'2026-12-07' }]), /esta semana/);
});

test('swaps gym sessions in one update and protects completed sessions', () => {
  const state = act(plan(), monday, 'a', 'done', true);
  assert.throws(() => withGymWeek(state, monday, [{ id:monday+':a', target:wednesday }]), /completadas/);
  const { rows } = withGymWeek(state, monday, [
    { id:wednesday+':b', target:friday }, { id:friday+':c', target:wednesday }
  ]);
  assert.deepEqual(rows.map(row => [row.block.title,row.scheduled_date]), [['Upper B',friday],['Upper C',wednesday]]);
});
