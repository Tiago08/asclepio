import { supabase } from './supabaseClient.js?v=36';
import { addFitnessDays, fitnessChange, fitnessWeekday, withFitnessPlan, withGymWeek } from './fitnessSchedule.js?v=36';

export { FITNESS_TYPES, FITNESS_DAYS, fitnessWeek, fitnessCalendar, newFitnessBlock } from './fitnessSchedule.js?v=36';

export async function getFitness(userId, from, to) {
  const template = await supabase.from('fitness_templates').select('plan,revision,native_from')
    .eq('user_id', userId).maybeSingle();
  if (template.error) throw template.error;
  const partials = await supabase.from('fitness_partials').select('id').eq('user_id', userId)
    .gte('recorded_on', from).lte('recorded_on', to);
  if (partials.error && !['42P01','PGRST205'].includes(partials.error.code)) throw partials.error;
  const partialIds = new Set(partials.data?.map(row => row.id));
  const schedule = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from('fitness_schedule')
      .select('id,original_date,scheduled_date,position,status,block,fitness_completions(id)')
      .eq('user_id', userId)
      .or('and(original_date.gte.' + from + ',original_date.lte.' + to + '),and(scheduled_date.gte.' + from + ',scheduled_date.lte.' + to + ')')
      .order('id').range(offset, offset + 499);
    if (error) throw error;
    schedule.push(...data.map(row => ({ ...row, partial:partialIds.has(row.id), done: Boolean(row.fitness_completions?.id || row.fitness_completions?.length) })));
    if (data.length < 500) break;
  }
  const row = template.data;
  return { plan: row?.plan ?? [], revision: row?.revision ?? 0, nativeFrom: row?.native_from, schedule, partialSupported:!partials.error };
}

async function updateFitness(userId, from, to, change) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const state = await getFitness(userId, from, to);
    const update = change(state);
    const { data, error } = update.partial ? await supabase.rpc('save_fitness_partial', {
      expected_user:userId, expected_revision:state.revision, dated_row:update.rows[0],
      is_partial:update.partial.done
    }) : await supabase.rpc('save_fitness_changes', {
      expected_user: userId, expected_revision: state.revision, new_plan: update.plan ?? null,
      dated_rows: update.rows ?? [], completion: update.completion ?? null
    });
    if (error) throw error;
    if (data) return update;
  }
  throw new Error('Fitness se está actualizando. Intenta de nuevo.');
}

export function saveFitnessPlan(userId, date, days, expectedPlan, start) {
  return updateFitness(userId, date, addFitnessDays(date, 1), state => {
    if (JSON.stringify(state.plan) !== JSON.stringify(expectedPlan)) {
      throw new Error('La plantilla cambió en otro dispositivo. Vuelve a abrir el editor.');
    }
    return withFitnessPlan(state, date, days, start);
  });
}

export function updateFitnessBlock(userId, change) {
  const to = typeof change.target === 'string' && change.target > change.date ? change.target : change.date;
  return updateFitness(userId, addFitnessDays(change.today,-1), addFitnessDays(to,1), state => fitnessChange(state, change));
}

export function saveGymWeek(userId, today, changes, expectedRevision) {
  const monday = addFitnessDays(today, -fitnessWeekday(today));
  return updateFitness(userId, addFitnessDays(monday,-1), addFitnessDays(monday, 7), state => {
    if(state.revision !== expectedRevision) throw new Error('La semana cambió. Vuelve a abrir el organizador.');
    return withGymWeek(state, today, changes);
  });
}
