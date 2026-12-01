import { supabase } from './supabaseClient.js?v=32';
import { withFitnessPlan, withFitnessMark, withFitnessPostponement } from './fitnessSchedule.js?v=32';

export { FITNESS_TYPES, FITNESS_DAYS, fitnessWeek, fitnessCalendar, newFitnessBlock } from './fitnessSchedule.js?v=32';

const fields = 'plan,history,revision';

async function readFitness(userId) {
  const { data, error } = await supabase.from('fitness_plans').select(fields)
    .eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

function emptyFitness() {
  return { plan: [], history: {}, revision: 0 };
}

export async function getFitness(userId) {
  return await readFitness(userId) ?? emptyFitness();
}

async function updateFitness(userId, change) {
  // Rebase a check on fresh data when a simultaneous change wins the write.
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await readFitness(userId);
    const previous = row ?? emptyFitness();
    const next = change(previous);
    if (next === previous) return previous;

    const { plan, history } = next;
    const table = supabase.from('fitness_plans');
    const query = row
      ? table.update({ plan, history, revision: row.revision + 1 }).eq('user_id', userId).eq('revision', row.revision)
      : table.insert({ user_id: userId, plan, history, revision: 0 });
    const { data, error } = await query.select(fields).maybeSingle();
    if (error && (row || error.code !== '23505')) throw error;
    if (data) return data;
  }
  throw new Error('Fitness se está actualizando. Intenta guardar de nuevo.');
}

export function saveFitnessPlan(userId, date, days, expectedPlan) {
  return updateFitness(userId, state => {
    if (expectedPlan && JSON.stringify(state.plan) !== JSON.stringify(expectedPlan)) {
      throw new Error('El plan cambió en otro dispositivo. Vuelve a abrir el editor.');
    }
    return withFitnessPlan(state, date, days);
  });
}

export function setFitnessDone(userId, date, blockId, done) {
  return updateFitness(userId, state => withFitnessMark(state, date, blockId, done));
}

export function setFitnessPostponed(userId, date, postponed) {
  return updateFitness(userId, state => withFitnessPostponement(state, date, postponed));
}
