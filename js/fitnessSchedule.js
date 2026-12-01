export const FITNESS_DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

export const FITNESS_TYPES = [
  { key: 'gym', label: 'Gimnasio' },
  { key: 'casa', label: 'En casa' },
  { key: 'core', label: 'Core' },
  { key: 'movilidad', label: 'Movilidad' },
  { key: 'cardio', label: 'Cardio' },
  { key: 'futbol', label: 'Fútbol' },
  { key: 'boxeo', label: 'Boxeo' },
  { key: 'pliometria', label: 'Pliometría' }
];

function addDays(date, count) {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + count);
  return day.toISOString().slice(0, 10);
}

function weekday(date) {
  return (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
}

export function newFitnessBlock(type, title = '', details = '', optional = false) {
  return { id: crypto.randomUUID(), type, title, details: type === 'gym' ? '' : details, optional };
}

export function fitnessWeek(state, date) {
  // Include an edit queued for tomorrow when today's progress already exists.
  const version = state.plan.findLast(plan => plan.date <= addDays(date, 1));
  return version?.days ?? FITNESS_DAYS.map(() => []);
}

export function withFitnessPlan(state, date, days) {
  const marks = state.history[date];
  const effectiveDate = marks?.done.length || marks?.postponed ? addDays(date, 1) : date;
  const plan = state.plan.filter(version => version.date < effectiveDate);
  plan.push({
    date: effectiveDate,
    days: days.map(blocks => blocks.map(({ id, type, title, details, optional }) => ({
      id, type, title: title.trim(), details: type === 'gym' ? '' : details.trim(), optional: Boolean(optional)
    })))
  });
  return { ...state, plan };
}

/** Resolve the shifted calendar and retain completed entries on their original dates. */
export function fitnessCalendar(state, from, to) {
  if (!state.plan.length) return [];

  const days = [];
  const start = state.plan[0].date;
  let scheduledFor = start;
  let versionIndex = 0;
  const carriedDone = new Set();

  for (let date = start; date <= to; date = addDays(date, 1)) {
    while (state.plan[versionIndex + 1]?.date <= date) versionIndex++;
    const planDay = weekday(scheduledFor);
    const marks = state.history[date];
    const blocks = state.plan[versionIndex].days[planDay]
      .filter(block => !carriedDone.has(block.id))
      .map(block => ({ ...block, done: marks?.done.includes(block.id) ?? false, moved: scheduledFor !== date }));
    const canPostpone = blocks.some(block => block.type === 'gym' && !block.done);
    const postponed = canPostpone && (date < to || marks?.postponed === true);

    if (date >= from) {
      days.push({ date, scheduledFor, planDay, blocks, canPostpone, postponed,
        postponedTo: postponed ? addDays(date, 1) : null });
    }

    if (postponed) {
      for (const block of blocks) if (block.done) carriedDone.add(block.id);
    } else {
      carriedDone.clear();
      scheduledFor = addDays(scheduledFor, 1);
    }
  }

  return days;
}

export function withFitnessMark(state, date, blockId, done) {
  const day = fitnessCalendar(state, date, date)[0];
  const block = day?.blocks.find(item => item.id === blockId);
  if (!block) throw new Error('Este bloque ya no está en el plan de hoy. Vuelve a abrir Fitness.');
  if (block.done === done) return state;
  if (block.type === 'gym' && day.postponed) {
    throw new Error('Deshaz el aplazamiento antes de marcar el gimnasio.');
  }
  const marks = state.history[date] ?? { done: [] };
  const completed = done ? [...marks.done, blockId] : marks.done.filter(id => id !== blockId);
  return { ...state, history: { ...state.history, [date]: { ...marks, done: completed } } };
}

export function withFitnessPostponement(state, date, postponed) {
  const day = fitnessCalendar(state, date, date)[0];
  if (!day?.canPostpone) throw new Error('No hay una sesión de gimnasio pendiente.');
  if (day.postponed === postponed) return state;
  const marks = state.history[date] ?? { done: [] };
  return { ...state, history: { ...state.history, [date]: { ...marks, postponed } } };
}
