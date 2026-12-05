export const FITNESS_DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

export const FITNESS_TYPES = [
  { key: 'gym', label: 'Gimnasio', group: 'training', mode: 'sequence' },
  { key: 'casa', label: 'En casa', group: 'extras', mode: 'flexible' },
  { key: 'core', label: 'Core', group: 'extras', mode: 'flexible' },
  { key: 'boxeo', label: 'Boxeo', group: 'extras', mode: 'flexible' },
  { key: 'futbol', label: 'Fútbol', group: 'extras', mode: 'flexible' },
  { key: 'potencia', label: 'Potencia', group: 'extras', mode: 'flexible' },
  { key: 'pliometria', label: 'Pliometría', group: 'extras', mode: 'flexible' },
  { key: 'movilidad', label: 'Movilidad', group: 'recovery', mode: 'daily' }
];

export const fitnessType = key => FITNESS_TYPES.find(type => type.key === key);
export const fitnessGroup = block => block.type === 'casa' && /^recuperaci[oó]n\b/i.test(block.title)
  ? 'recovery' : fitnessType(block.type)?.group || 'extras';
const nameOnly = type => type === 'gym' || type === 'cardio';
const inactive = block => block.suspended === true || ['suspended', 'suspendida', 'suspendido'].includes(block.status);
const inTemplate = block => block.type !== 'cardio' && !inactive(block);

export function addFitnessDays(date, count) {
  const day = new Date(date + 'T12:00:00Z');
  day.setUTCDate(day.getUTCDate() + count);
  return day.toISOString().slice(0, 10);
}

export function fitnessWeekday(date) {
  return (new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7;
}

export function exerciseRows(block) {
  if (nameOnly(block.type)) return [];
  const rows = [];
  let exercise;
  for (const line of String(block.details || '').split('\n').map(line => line.trim()).filter(Boolean)) {
    if (line.startsWith('↳ ')) {
      if (exercise) (exercise.technique ||= []).push(line.slice(2));
      continue;
    }
    const [name, ...dose] = line.split(/\s+·\s+/);
    exercise = /\b(?:cardio(?:vascular)?|pallof)\b/i.test(name) ? null : { name, dose:dose.join(' · ') };
    if (exercise) rows.push(exercise);
  }
  return rows;
}

export function editableDetails(block) {
  return exerciseRows(block).flatMap(({name,dose,technique=[]}) => [[name,dose].filter(Boolean).join(' · '), ...technique.map(line => '↳ '+line)]).join('\n');
}

export function newFitnessBlock(type) {
  return { id: crypto.randomUUID(), type, title: '', details: '', optional: false };
}

const cardioKeys = ['modality', 'duration', 'intensity'];

export function fitnessCardio(block) {
  if (block.type !== 'gym' || !cardioKeys.every(key => typeof block.cardio?.[key] === 'string' && block.cardio[key].trim())) return null;
  return Object.fromEntries(cardioKeys.map(key => [key, block.cardio[key].trim()]));
}

function gymFields(block) {
  if (block.type !== 'gym') return {};
  const cardio = fitnessCardio(block);
  const gymNote = block.gymNote?.trim();
  return { ...(cardio && {cardio}), ...(gymNote && {gymNote}) };
}

function templateFor(state, date) {
  return state.plan.findLast(version => version.date <= date);
}

export function fitnessWeek(state, date) {
  return (templateFor(state, addFitnessDays(date, 1))?.days ?? FITNESS_DAYS.map(() => []))
    .map(blocks => blocks.filter(inTemplate));
}

export function withFitnessPlan(state, date, days, start = date) {
  const effective = start > date ? start : state.schedule.some(row => row.original_date === date || row.scheduled_date === date)
    ? addFitnessDays(date, 1) : date;
  const plan = state.plan.filter(version => version.date !== effective);
  plan.push({
    date: effective,
    days: days.map(blocks => blocks.filter(inTemplate).map(block => ({
      id: block.id, type: block.type, title: block.title.trim(),
      details: editableDetails(block), optional: Boolean(block.optional), ...gymFields(block)
    })))
  });
  plan.sort((a,b) => a.date.localeCompare(b.date));
  return { plan, effective };
}

function occurrences(state, date) {
  if (state.nativeFrom && date < state.nativeFrom) return [];
  const blocks = templateFor(state, date)?.days[fitnessWeekday(date)] ?? [];
  return blocks.map((block, position) => ({
    id: date + ':' + block.id, original_date: date, scheduled_date: date,
    block, position, status: 'scheduled'
  })).filter(row => inTemplate(row.block));
}

export function fitnessCalendar(state, from, to) {
  const saved = new Map(state.schedule.map(row => [row.id, row]));
  const days = [];
  for (let date = from; date <= to; date = addFitnessDays(date, 1)) {
    const dated = state.schedule.filter(row => row.scheduled_date === date || row.original_date === date);
    const projected = occurrences(state, date).filter(row => !saved.has(row.id));
    const blocks = [...projected, ...dated]
      .filter(row => row.block.type !== 'cardio' && (!inactive(row.block) || (row.scheduled_date === date && row.done)))
      .sort((a, b) => a.original_date.localeCompare(b.original_date) || a.position - b.position)
      .map(row => ({
        ...row.block, id: row.id, done: row.scheduled_date === date && Boolean(row.done),
        partial: row.scheduled_date === date && !row.done && Boolean(row.partial), date, originalDate: row.original_date,
        scheduledDate: row.scheduled_date, status: row.scheduled_date !== date ? 'rescheduled' : row.status,
        position: row.position
      }));
    days.push({ date, blocks });
  }
  return days;
}

function datedRow(block, date, status) {
  const { id, type, title, details, optional, originalDate, position } = block;
  return {
    id, original_date: originalDate, scheduled_date: date, position, status,
    block: { type, title, details, optional, ...gymFields(block) }
  };
}

export function gymWeek(state, today) {
  const from = addFitnessDays(today, -fitnessWeekday(today));
  const to = addFitnessDays(from, 6);
  const materialized = new Set(state.schedule.map(row => row.id));
  const days = fitnessCalendar(state, from, to);
  const sessions = days.flatMap(day => day.blocks.filter(block => block.type === 'gym' && block.status !== 'rescheduled'))
    .map(block => ({ ...block, materialized: materialized.has(block.id) }));
  return { from, to, available: days.map(day => day.date).filter(date => date >= today), sessions };
}

export function withGymWeek(state, today, changes) {
  const week = gymWeek(state, today);
  const sessions = new Map(week.sessions.map(block => [block.id, block]));
  const rows = changes.map(({ id, target, title, cardio, custom }) => {
    const source = sessions.get(id);
    if (source?.done || source?.partial) throw new Error('Las sesiones completadas o parciales se mantienen en su fecha.');
    if (target !== 'skip' && !week.available.includes(target)) throw new Error('Elige un día disponible de esta semana.');
    if (custom) {
      if (source || target === 'skip' || !title?.trim()) throw new Error('Elige un día y escribe el nombre de la sesión.');
      return datedRow({ id, type:'gym', title:title.trim(), details:'', optional:false, cardio,
        originalDate:target, position:0 }, target, 'scheduled');
    }
    if (!source) throw new Error('La sesión cambió. Vuelve a abrir la semana.');
    if (target === 'skip') return datedRow(source, source.date, 'skipped');
    // Una sesión fechada conserva la ficha de gimnasio que ya tenía al guardarse.
    const block = source.materialized ? source : { ...source, title:title?.trim() || source.title, cardio:cardio ?? source.cardio };
    return datedRow(block, target, 'scheduled');
  });
  const changed = new Set(rows.map(row => row.id));
  const preview = { ...state, schedule:[...state.schedule.filter(row => !changed.has(row.id)), ...rows] };
  for (const row of rows.filter(row => row.status === 'scheduled')) checkRecovery(preview, row.block, row.scheduled_date, row.id);
  return { rows };
}

function checkRecovery(state, session, date, id) {
  const title = session.title?.trim().toLowerCase();
  const days = fitnessCalendar(state, addFitnessDays(date, -1), addFitnessDays(date, 1));
  if (days.some(day => day.blocks.some(block => block.id !== id && block.status === 'scheduled' &&
    ((session.type === 'movilidad' && block.type === 'movilidad' && day.date === date) ||
    (session.type === 'gym' && block.type === 'gym' && title === block.title?.trim().toLowerCase()))))) {
    throw new Error(session.type === 'gym' ? 'Ya hay una sesión equivalente ese día o en un día contiguo. Elige una fecha con descanso entre ambas.' : 'Ya hay movilidad programada ese día.');
  }
}

export function fitnessChange(state, { date, id, action, target, today }) {
  if (date < today) throw new Error('Esta fecha pertenece al historial.');
  const source = fitnessCalendar(state, date, date)[0].blocks.find(block => block.id === id);
  if (!source || source.status !== 'scheduled') throw new Error('El bloque cambió. Vuelve a abrir Fitness.');
  if (action === 'done') {
    if (date !== today) throw new Error('Solo puedes marcar actividades de hoy.');
    return { rows: [datedRow(source, date, 'scheduled')], completion: { id, date, done: target } };
  }
  if (action === 'partial') {
    if (date !== today || source.done) throw new Error('El registro parcial está disponible en bloques de hoy que sigan abiertos.');
    return { rows:[datedRow(source, date, 'scheduled')], partial:{ id, date, done:target } };
  }
  if (source.done) throw new Error('Este bloque ya está completado.');
  if (source.partial) throw new Error('Este bloque tiene un registro parcial.');
  if (action === 'skip') return { rows: [datedRow(source, date, 'skipped')] };

  if (target === date || target < today) {
    throw new Error('Selecciona una fecha válida para reprogramar.');
  }
  if (source.type === 'gym' || source.type === 'movilidad') checkRecovery(state, source, target, source.id);
  return { rows:[datedRow(source, target, 'scheduled')] };
}
