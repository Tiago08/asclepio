import { supabase } from './supabaseClient.js?v=35';
import { addFitnessDays, fitnessChange, fitnessWeekday, withFitnessPlan, withGymWeek } from './fitnessSchedule.js?v=35';

export { FITNESS_TYPES, FITNESS_DAYS, fitnessWeek, fitnessCalendar, newFitnessBlock } from './fitnessSchedule.js?v=35';

export async function getFitness(userId, from, to) {
  const template = await supabase.from('fitness_templates').select('plan,revision,native_from')
    .eq('user_id', userId).maybeSingle();
  if (template.error) throw template.error;
  const schedule = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from('fitness_schedule')
      .select('id,original_date,scheduled_date,position,status,block,fitness_completions(id)')
      .eq('user_id', userId)
      .or('and(original_date.gte.' + from + ',original_date.lte.' + to + '),and(scheduled_date.gte.' + from + ',scheduled_date.lte.' + to + ')')
      .order('id').range(offset, offset + 499);
    if (error) throw error;
    schedule.push(...data.map(row => ({ ...row, done: Boolean(row.fitness_completions?.id || row.fitness_completions?.length) })));
    if (data.length < 500) break;
  }
  const row = template.data;
  return { plan: row?.plan ?? [], revision: row?.revision ?? 0, nativeFrom: row?.native_from, schedule };
}

async function updateFitness(userId, from, to, change) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const state = await getFitness(userId, from, to);
    const update = change(state);
    const { data, error } = await supabase.rpc('save_fitness_changes', {
      expected_user: userId, expected_revision: state.revision, new_plan: update.plan ?? null,
      dated_rows: update.rows ?? [], completion: update.completion ?? null
    });
    if (error) throw error;
    if (data) return update;
  }
  throw new Error('Fitness se está actualizando. Intenta de nuevo.');
}

export function saveFitnessPlan(userId, date, days, expectedPlan) {
  return updateFitness(userId, date, addFitnessDays(date, 1), state => {
    if (JSON.stringify(state.plan) !== JSON.stringify(expectedPlan)) {
      throw new Error('La plantilla cambió en otro dispositivo. Vuelve a abrir el editor.');
    }
    return withFitnessPlan(state, date, days);
  });
}

export function updateFitnessBlock(userId, change) {
  const to = typeof change.target === 'string' && change.target > change.date ? change.target : change.date;
  return updateFitness(userId, change.today, to, state => fitnessChange(state, change));
}

export function saveGymWeek(userId, today, changes, expectedRevision) {
  const monday = addFitnessDays(today, -fitnessWeekday(today));
  return updateFitness(userId, monday, addFitnessDays(monday, 6), state => {
    if(state.revision !== expectedRevision) throw new Error('La semana cambió. Vuelve a abrir el organizador.');
    return withGymWeek(state, today, changes);
  });
}
