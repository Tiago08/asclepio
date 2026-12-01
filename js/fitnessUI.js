import {
  FITNESS_DAYS, FITNESS_TYPES, fitnessCalendar, fitnessWeek, getFitness,
  newFitnessBlock, saveFitnessPlan, setFitnessDone, setFitnessPostponed
} from './fitness.js?v=32';

const typeNames = new Map(FITNESS_TYPES.map(({ key, label }) => [key, label]));

export function createFitnessView({ area, userId, today, escapeHtml, notify }){
  const esc = escapeHtml;
  const attr = value => esc(value).replaceAll('"', '&quot;');
  let request = 0;

  async function render(){
    const owner = userId();
    if(!owner) return;
    const id = ++request;
    const date = today();
    area.innerHTML = '<p class="fitness-empty" role="status"><span class="spinner"></span> Cargando Fitness…</p>';
    try{
      const state = await getFitness(owner);
      if(id === request && userId() === owner) showDay(state, owner, date);
    }catch(err){
      if(id !== request || userId() !== owner) return;
      const missing = ['42P01', 'PGRST205'].includes(err.code);
      area.innerHTML = `<h1 class="fitness-title">Fitness</h1>
        <p class="fitness-empty" role="alert">${missing ? 'Fitness estará disponible después de activar la actualización en Supabase.' : 'No se pudo cargar tu planificación.'}</p>
        <button class="btn-ghost" type="button" data-fitness-retry>Volver a cargar</button>`;
      area.querySelector('[data-fitness-retry]').onclick = render;
    }
  }

  function showDay(state, owner, date, focusKey){
    if(userId() !== owner) return;
    const day = fitnessCalendar(state, date, date)[0];
    const actualDay = new Date(`${date}T12:00:00`).toLocaleDateString('es-VE', { weekday:'long', day:'numeric', month:'long' });
    const blocks = day?.blocks ?? [];
    const hasPlan = fitnessWeek(state, date).some(blocks => blocks.length);
    area.innerHTML = `<div class="fitness-header">
      <div><h1 class="fitness-title">Fitness</h1><p class="fitness-date">${esc(actualDay)}</p></div>
      <button class="btn-ghost fitness-edit" type="button" data-fitness-edit>Editar semana</button>
    </div>
    ${day?.postponed ? '<p class="fitness-note" role="status">Plan aplazado hasta mañana. Si completas otro bloque hoy, márcalo aquí.</p>' : ''}
    ${!day?.postponed && day?.scheduledFor && day.scheduledFor !== date ? `<p class="fitness-note">Plan del ${esc(FITNESS_DAYS[day.planDay].toLowerCase())} reprogramado para hoy.</p>` : ''}
    ${blocks.length && blocks.every(block => block.optional) ? '<p class="fitness-note">Día de descanso</p>' : ''}
    <div class="fitness-blocks">${blocks.length ? blocks.map(block => {
      const label = typeNames.get(block.type);
      const heading = block.title ? `${label} · ${block.title}` : label;
      return `<article class="fitness-block">
        <label class="fitness-block-top">
          <span><strong>${esc(heading)}</strong>${block.optional ? '<small>Opcional</small>' : ''}</span>
          <input class="fitness-check" type="checkbox" data-fitness-check="${attr(block.id)}" ${block.done ? 'checked' : ''} ${day.postponed && block.type === 'gym' && !block.done ? 'disabled' : ''}>
        </label>
        ${block.type !== 'gym' && block.details ? `<p class="fitness-details">${esc(block.details)}</p>` : ''}
      </article>`;
    }).join('') : `<p class="fitness-empty">${hasPlan ? 'Día de descanso' : 'Todavía no tienes una planificación. Edita la semana para añadir tus actividades.'}</p>`}</div>
    ${day?.canPostpone ? `<button class="btn-ghost fitness-delay" type="button" data-fitness-delay>${day.postponed ? 'Deshacer aplazamiento' : 'No fui al gimnasio · Aplazar lo pendiente'}</button>` : ''}`;

    async function act(write, key, fallback){
      if(date !== today()){ render(); return; }
      const controls = [...area.querySelectorAll('button:enabled, input:enabled')];
      controls.forEach(control => control.disabled = true);
      try{
        const updated = await write();
        showDay(updated, owner, date, key);
      }catch(err){
        if(userId() !== owner) return;
        fallback?.();
        controls.forEach(control => control.disabled = false);
        notify(err.message || 'No se pudo guardar el cambio');
      }
    }

    const checks = [...area.querySelectorAll('[data-fitness-check]')];
    const delay = area.querySelector('[data-fitness-delay]');
    checks.forEach(check => {
      const key = check.dataset.fitnessCheck;
      check.onchange = () => {
        const done = check.checked;
        act(() => setFitnessDone(owner, date, key, done), key, () => { check.checked = !done; });
      };
    });
    const edit = area.querySelector('[data-fitness-edit]');
    edit.onclick = () => showEditor(state, owner, date);
    if(delay) delay.onclick = () => act(() => setFitnessPostponed(owner, date, !day.postponed), 'delay');
    if(focusKey) (focusKey === 'delay' ? delay || edit : checks.find(check => check.dataset.fitnessCheck === focusKey))?.focus();
  }

  function showEditor(state, owner, date){
    const plan = fitnessWeek(state, date).map(blocks => blocks.map(block => ({ ...block })));
    let weekday = (new Date(`${date}T12:00:00`).getDay() + 6) % 7;
    area.innerHTML = `<button class="btn-link back-link" type="button" data-fitness-back>‹ Fitness</button>
      <h1 class="fitness-title">Planificación semanal</h1>
      <form class="fitness-editor">
        <div class="field"><label for="fitnessWeekday">Día de la semana</label><select id="fitnessWeekday">${FITNESS_DAYS.map((name, i) => `<option value="${i}">${esc(name)}</option>`).join('')}</select></div>
        <div class="fitness-blocks" data-fitness-draft></div>
        <button class="btn-ghost" type="button" data-fitness-add>Agregar bloque</button>
        <p class="fitness-note" data-fitness-message role="status"></p>
        <button class="btn-primary" type="submit" style="--cat-color:var(--c-gym)">Guardar semana</button>
      </form>`;
    const form = area.querySelector('form');
    const picker = form.querySelector('#fitnessWeekday');
    const fields = form.querySelector('[data-fitness-draft]');
    const message = form.querySelector('[data-fitness-message]');
    picker.value = weekday;

    function renderDraft(){
      fields.innerHTML = plan[weekday].map((block, i) => `<fieldset class="fitness-block fitness-draft">
        <legend>Bloque ${i + 1}</legend>
        <div class="field"><label for="fitnessType${i}">Actividad</label><select id="fitnessType${i}" data-fitness-field="type">${FITNESS_TYPES.map(({key,label}) => `<option value="${esc(key)}" ${block.type === key ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></div>
        <div class="field"><label for="fitnessTitle${i}">Nombre de la sesión</label><input id="fitnessTitle${i}" type="text" data-fitness-field="title" value="${attr(block.title)}" maxlength="80"></div>
        <div class="field" ${block.type === 'gym' ? 'hidden' : ''}><label for="fitnessDetails${i}">Ejercicios e instrucciones</label><textarea id="fitnessDetails${i}" data-fitness-field="details" rows="4" maxlength="4000">${esc(block.details)}</textarea></div>
        <label class="fitness-optional"><input type="checkbox" data-fitness-field="optional" ${block.optional ? 'checked' : ''}> Opcional</label>
        <button class="btn-link" type="button" data-fitness-remove>Quitar bloque</button>
      </fieldset>`).join('') || '<p class="fitness-empty">Día de descanso</p>';

      [...fields.querySelectorAll('fieldset')].forEach((fieldset, i) => {
        const block = plan[weekday][i];
        fieldset.oninput = ({ target }) => {
          const field = target.dataset.fitnessField;
          if(!field) return;
          block[field] = field === 'optional' ? target.checked : target.value;
          if(field === 'type') fieldset.querySelector('textarea').parentElement.hidden = target.value === 'gym';
        };
        fieldset.querySelector('[data-fitness-remove]').onclick = () => {
          plan[weekday].splice(i, 1);
          renderDraft();
        };
      });
    }

    picker.onchange = () => { weekday = Number(picker.value); renderDraft(); };
    form.querySelector('[data-fitness-add]').onclick = () => {
      plan[weekday].push(newFitnessBlock('gym', '', ''));
      renderDraft();
      fields.querySelector('fieldset:last-child select').focus();
    };
    area.querySelector('[data-fitness-back]').onclick = () => showDay(state, owner, date);
    form.onsubmit = async event => {
      event.preventDefault();
      const unnamedGym = plan.findIndex(blocks => blocks.some(block => block.type === 'gym' && !block.title.trim()));
      if(unnamedGym !== -1){
        weekday = unnamedGym;
        picker.value = weekday;
        renderDraft();
        message.textContent = 'Escribe el nombre de la sesión de gimnasio.';
        const index = plan[weekday].findIndex(block => block.type === 'gym' && !block.title.trim());
        fields.querySelector(`#fitnessTitle${index}`).focus();
        return;
      }
      const controls = [...area.querySelectorAll('select, button, input, textarea')];
      controls.forEach(control => control.disabled = true);
      message.textContent = 'Guardando…';
      try{
        const currentDate = today();
        const saved = await saveFitnessPlan(owner, currentDate, plan, state.plan);
        if(userId() === owner){ showDay(saved, owner, currentDate); notify('Semana guardada'); }
      }catch(err){
        controls.forEach(control => control.disabled = false);
        message.textContent = err.message || 'No se pudo guardar la semana.';
      }
    };
    renderDraft();
    picker.focus();
  }

  function clear(){
    request++;
    area.replaceChildren();
  }

  return { render, clear };
}
