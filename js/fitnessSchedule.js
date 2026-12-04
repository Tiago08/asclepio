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
  return String(block.details || '').split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const [name, ...dose] = line.split(/\s+·\s+/);
      return { name, dose: dose.join(' · ') };
    })
    .filter(({ name }) => !/\b(?:cardio(?:vascular)?|pallof)\b/i.test(name));
}

export function editableDetails(block) {
  return exerciseRows(block).map(({ name, dose }) => [name, dose].filter(Boolean).join(' · ')).join('\n');
}

export function newFitnessBlock(type) {
  return { id: crypto.randomUUID(), type, title: '', details: '', optional: false };
}

const cardioKeys = ['modality', 'duration', 'intensity'];

export function fitnessCardio(block) {
  if (block.type !== 'gym' || !cardioKeys.every(key => typeof block.cardio?.[key] === 'string' && block.cardio[key].trim())) return null;
  return Object.fromEntries(cardioKeys.map(key => [key, block.cardio[key].trim()]));
}

function gymCardioFields(block) {
  const cardio = fitnessCardio(block);
  return cardio ? { cardio } : {};
}

function templateFor(state, date) {
  return state.plan.findLast(version => version.date <= date);
}

export function fitnessWeek(state, date) {
  return (templateFor(state, addFitnessDays(date, 1))?.days ?? FITNESS_DAYS.map(() => []))
    .map(blocks => blocks.filter(inTemplate));
}

export function withFitnessPlan(state, date, days) {
  const effective = state.schedule.some(row => row.original_date === date || row.scheduled_date === date)
    ? addFitnessDays(date, 1) : date;
  const plan = state.plan.filter(version => version.date < effective);
  plan.push({
    date: effective,
    days: days.map(blocks => blocks.filter(inTemplate).map(block => ({
      id: block.id, type: block.type, title: block.title.trim(),
      details: editableDetails(block), optional: Boolean(block.optional), ...gymCardioFields(block)
    })))
  });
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
        ...row.block, id: row.id, done: row.scheduled_date === date && Boolean(row.done), date, originalDate: row.original_date,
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
    block: { type, title, details, optional, ...gymCardioFields(block) }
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
    if (source?.done) throw new Error('Las sesiones completadas se mantienen en su fecha.');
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
  return { rows };
}

export function fitnessChange(state, { date, id, action, target, today }) {
  if (date < today) throw new Error('Esta fecha pertenece al historial.');
  const source = fitnessCalendar(state, date, date)[0].blocks.find(block => block.id === id);
  if (!source || source.status !== 'scheduled') throw new Error('El bloque cambió. Vuelve a abrir Fitness.');
  if (action === 'done') {
    if (date !== today) throw new Error('Solo puedes marcar actividades de hoy.');
    return { rows: [datedRow(source, date, 'scheduled')], completion: { id, date, done: target } };
  }
  if (source.done) throw new Error('Este bloque ya está completado.');
  if (action === 'skip') return { rows: [datedRow(source, date, 'skipped')] };

  const mode = fitnessType(source.type)?.mode;
  if (mode === 'daily') throw new Error('La movilidad corresponde a este día.');
  if (target === date || target < today || (mode === 'sequence' && target < date)) {
    throw new Error('Selecciona una fecha válida para reprogramar.');
  }
  if (mode !== 'sequence') return { rows: [datedRow(source, target, 'scheduled')] };

  // Adelantar sesiones en la cola saltaría el orden. Si escoges una fecha
  // que cruza otras sesiones, llegan en su mismo orden, junto con el plan de ese día.
  const gym = fitnessCalendar(state, today, target).flatMap(day => day.blocks)
    .filter(block => block.type === 'gym' && block.status === 'scheduled');
  const compare = block => block.originalDate.localeCompare(source.originalDate) || block.position - source.position;
  if (gym.some(block => compare(block) > 0 && block.done && block.date <= target)) {
    throw new Error('Ya completaste una sesión posterior. Elige otra fecha u omite esta sesión.');
  }
  const following = gym.filter(block => compare(block) > 0 && !block.done && block.date < target);
  return { rows: [source, ...following].map(block => datedRow(block, target, 'scheduled')) };
}
