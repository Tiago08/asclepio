import { getFitness, saveFitnessPlan, saveGymWeek, updateFitnessBlock } from './fitness.js?v=36';
import {
  FITNESS_DAYS, FITNESS_TYPES, addFitnessDays, editableDetails, exerciseRows, fitnessCalendar,
  fitnessCardio, fitnessGroup, fitnessType, fitnessWeek, fitnessWeekday, gymWeek, newFitnessBlock
} from './fitnessSchedule.js?v=36';

const groups = [['training', 'Entrenamiento'], ['extras', 'Complementarios'], ['recovery', 'Recuperación']];
const icons = {
  training: '<path d="M6 6v12m12-12v12M3 9v6m18-6v6M6 12h12"/>',
  extras: '<path d="M4 12h4l3-7 3 14 2-7h4"/>',
  recovery: '<path d="M19 5C9 5 5 9 5 15c0 3 2 4 4 4 6 0 10-5 10-14ZM5 19l9-9"/>',
  edit: '<path d="m14 7 3 3M5 19l4-1 10-10a2 2 0 0 0-3-3L6 15l-1 4Z"/>',
  left: '<path d="m14 6-6 6 6 6"/>',
  right: '<path d="m10 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'
};
const icon = key => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + icons[key] + '</svg>';
const longDate = date => new Date(date + 'T12:00:00').toLocaleDateString('es-VE', { weekday:'long', day:'numeric', month:'long' });
const shortDate = date => new Date(date + 'T12:00:00').toLocaleDateString('es-VE', { day:'numeric', month:'short' });
const statusText = {
  skipped: 'Omitido', deferred: 'Aplazado',
  rescheduled: 'Reprogramado'
};

export function createFitnessView({ area, userId, today, escapeHtml, notify }){
  const esc = escapeHtml;
  const attr = value => esc(value).replaceAll('"', '&quot;');
  const expanded = new Set();
  let request = 0;
  const cardioLabels = [['modality','Modalidad'], ['duration','Duración'], ['intensity','Intensidad']];
  const cardioInputs = (block, prefix) => `<div class="fitness-cardio-fields">${cardioLabels.map(([key, label]) =>
    `<div class="field"><label for="${prefix}-${key}">${label}</label><input type="text" id="${prefix}-${key}" data-cardio="${key}" maxlength="80" value="${attr(block.cardio?.[key] || '')}"></div>`
  ).join('')}</div>`;
  const cardioLine = block => {
    const cardio = fitnessCardio(block);
    return cardio ? Object.values(cardio).join(' · ') : '';
  };
  const readCardio = node => Object.fromEntries([...node.querySelectorAll('[data-cardio]')].map(input => [input.dataset.cardio, input.value.trim()]));
  const partialCardio = cardio => Object.values(cardio || {}).some(Boolean) && !fitnessCardio({type:'gym', cardio});

  async function render(selected = today(), { focusDay = false, restoreScroll = 0, quiet = false } = {}){
    const owner = userId();
    if(!owner) return;
    const id = ++request;
    const monday = addFitnessDays(selected, -fitnessWeekday(selected));
    const sunday = addFitnessDays(monday, 6);
    if(!quiet) area.innerHTML = '<p class="fitness-empty" role="status"><span class="spinner"></span> Cargando Fitness…</p>';
    try{
      const state = await getFitness(owner, monday, sunday);
      if(id === request && userId() === owner){
        showDay(state, owner, selected, monday, sunday, focusDay);
        window.scrollTo({ top: restoreScroll });
      }
    }catch(err){
      if(id !== request || userId() !== owner) return;
      const missing = ['42P01', 'PGRST205'].includes(err.code);
      area.innerHTML = `<h1 class="fitness-title">Fitness</h1>
        <p class="fitness-empty" role="alert">${missing ? 'Fitness requiere la actualización de Supabase.' : 'No se pudo cargar tu planificación.'}</p>
        <button class="btn-ghost" type="button" data-fitness-retry>Volver a cargar</button>`;
      area.querySelector('[data-fitness-retry]').onclick = () => render(selected);
    }
  }

  function showDay(state, owner, selected, monday, sunday, focusDay = false){
    const now = today();
    const currentRequest = request;
    const days = fitnessCalendar(state, monday, sunday);
    const blocks = days.find(day => day.date === selected).blocks;
    const planned = blocks.filter(block => block.status === 'scheduled' && !block.optional);
    const completed = planned.filter(block => block.done).length;
    const hasPlan = state.plan.length > 0;

    function blockHtml(block, group, index){
      const type = fitnessType(block.type);
      const name = [type?.label || 'Actividad', block.title].filter(Boolean).join(' · ');
      const gym = block.type === 'gym' && block.title;
      const title = gym ? block.title : name;
      const subtitle = [gym ? type.label : '', block.optional ? 'Opcional' : ''].filter(Boolean).join(' · ');
      const cardio = cardioLine(block);
      const id = attr(block.id);
      const rows = exerciseRows(block);
      const open = expanded.has(block.id);
      const status = statusText[block.status];
      const checkable = selected === now && !status;
      const editable = selected >= now && !block.done && !status && !block.partial;
      const canMarkPartial = checkable && !block.done && state.partialSupported;
      const actionable = editable || canMarkPartial;
      const infoId = 'fitness-exercises-' + group + '-' + index;
      const label = `<span class="fitness-kind">${icon(group)}</span><span class="fitness-item-name"><strong>${esc(title)}</strong>${subtitle ? `<small>${esc(subtitle)}</small>` : ''}${cardio ? `<small class="fitness-cardio">${esc(cardio)}</small>` : ''}${block.gymNote ? `<small>${esc(block.gymNote)}</small>` : ''}${block.partial ? '<small>Parcial</small>' : ''}</span>`;
      return `<article class="fitness-block${status ? ' is-inactive' : ''}" data-fitness-block="${id}">
        <div class="fitness-block-top">
          ${rows.length ? `<button class="fitness-expand" type="button" data-fitness-expand aria-expanded="${open}" aria-controls="${infoId}">${label}${icon('down')}</button>`
            : `<div class="fitness-item">${label}</div>`}
          ${status ? `<span class="fitness-status">${status}${block.status === 'rescheduled' ? ' · ' + esc(shortDate(block.scheduledDate)) : ''}</span>`
            : `<label class="fitness-check${checkable ? '' : ' is-readonly'}">
                <input type="checkbox" data-fitness-check aria-label="${attr(name)}" ${block.done ? 'checked' : ''} ${checkable ? '' : 'disabled'}>
                <span>${icon('check')}</span>
              </label>`}
          ${actionable ? `<button class="fitness-icon" type="button" data-fitness-menu aria-expanded="false" aria-label="Opciones de ${attr(name)}">${icon('more')}</button>` : ''}
        </div>
        ${rows.length ? `<ul id="${infoId}" class="fitness-exercises" ${open ? '' : 'hidden'}>${rows.map(row =>
          `<li${row.dose ? '' : ' class="fitness-instruction"'}><span>${esc(row.name)}</span>${row.dose ? `<span>${esc(row.dose)}</span>` : ''}${row.technique ? `<div class="fitness-technique">${row.technique.map(line => `<p>${esc(line)}</p>`).join('')}</div>` : ''}</li>`
        ).join('')}</ul>` : ''}
        ${actionable ? `<div class="fitness-actions" hidden>
          ${canMarkPartial ? `<button class="btn-link" type="button" data-fitness-partial>${block.partial ? 'Quitar registro parcial' : 'Registrar parcial'}</button>` : ''}
          ${editable ? `<button class="btn-link" type="button" data-fitness-move>Reprogramar</button>
          <button class="btn-link" type="button" data-fitness-skip>Omitir</button><form class="fitness-move" hidden>
            <label>Trasladar al <input type="date" required min="${now}" value="${addFitnessDays(selected, 1)}"></label>
            <button class="btn-primary" type="submit">Confirmar</button>
          </form>` : ''}
        </div>` : ''}
      </article>`;
    }

    area.innerHTML = `<div class="fitness-header">
      <h1 class="fitness-title">Fitness</h1>
      <button class="fitness-edit" type="button" data-fitness-edit>${icon('edit')} Editar semana</button>
    </div>
    <section class="fitness-calendar" aria-label="Calendario semanal">
      <div class="fitness-week-heading">
        <button class="fitness-icon" type="button" data-fitness-week="-7" aria-label="Semana anterior">${icon('left')}</button>
        <span>${esc(shortDate(monday))} – ${esc(shortDate(sunday))}</span>
        <button class="fitness-icon" type="button" data-fitness-week="7" aria-label="Semana siguiente">${icon('right')}</button>
      </div>
      <div class="fitness-week">${days.map((day, index) => `<button type="button" data-fitness-day="${day.date}" aria-label="${esc(longDate(day.date))}" aria-pressed="${day.date === selected}" ${day.date === now ? 'aria-current="date"' : ''}>
        <span>${FITNESS_DAYS[index].slice(0, 2)}</span><strong>${Number(day.date.slice(-2))}</strong>
        <i class="${day.blocks.some(block => block.status === 'scheduled') ? 'has-fitness' : ''}" aria-hidden="true"></i>
      </button>`).join('')}</div>
    </section>
    ${now >= monday && now <= sunday ? '<button class="btn-link fitness-reorganize" type="button" data-fitness-reorganize>Reorganizar esta semana</button>' : ''}
    <div class="fitness-day-heading">
      <h2 class="fitness-date">${esc(longDate(selected))}</h2>
      ${selected === now ? '' : '<button class="btn-link" type="button" data-fitness-today>Hoy</button>'}
    </div>
    ${planned.length ? `<div class="fitness-progress"><progress aria-label="Progreso del día" value="${completed}" max="${planned.length}"></progress><span>${completed}/${planned.length}</span></div>` : ''}
    ${blocks.length ? groups.map(([key, label]) => {
      const items = blocks.filter(block => fitnessGroup(block) === key);
      return items.length ? `<section class="fitness-group" aria-label="${label}"><h3>${label}</h3>
        <div class="fitness-blocks">${items.map((block, index) => blockHtml(block, key, index)).join('')}</div></section>` : '';
    }).join('') : `<p class="fitness-empty">${hasPlan ? 'Sin actividades programadas.' : 'Edita la semana para añadir tus actividades.'}</p>`}`;

    function closeMenu(menu, button){
      menu.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    }

    async function act(block, action, target, restoreScroll = window.scrollY){
      const controls = [...area.querySelectorAll('button:enabled, input:enabled')];
      controls.forEach(control => { control.disabled = true; });
      try{
        await updateFitnessBlock(owner, { date: selected, id: block.id, action, target, today: today() });
        if(userId() === owner && request === currentRequest){
          await render(selected, { restoreScroll, quiet:true });
          if(action === 'done') findCheck(block.id)?.focus({ preventScroll:true });
          if(action !== 'done') notify(action === 'partial' ? (target ? 'Bloque parcial registrado' : 'Registro parcial retirado') : action === 'skip' ? 'Bloque omitido' : 'Bloque reprogramado');
        }
      }catch(err){
        controls.forEach(control => { control.disabled = false; });
        if(action === 'done'){
          const check = findCheck(block.id);
          if(check) check.checked = block.done;
        }
        if(userId() === owner && request === currentRequest) notify(err.message || 'No se pudo guardar el cambio');
      }
    }

    function findCheck(id){
      return [...area.querySelectorAll('[data-fitness-check]')]
        .find(control => control.closest('article').dataset.fitnessBlock === id);
    }

    const dayButtons = [...area.querySelectorAll('[data-fitness-day]')];
    dayButtons.forEach(button => {
      button.onclick = () => showDay(state, owner, button.dataset.fitnessDay, monday, sunday, true);
    });
    if(focusDay) dayButtons.find(button => button.dataset.fitnessDay === selected)?.focus({ preventScroll:true });
    area.querySelectorAll('[data-fitness-week]').forEach(button => {
      button.onclick = () => render(addFitnessDays(selected, Number(button.dataset.fitnessWeek)), { focusDay:true });
    });
    const goToday = area.querySelector('[data-fitness-today]');
    if(goToday) goToday.onclick = () => render(today(), { focusDay:true });
    area.querySelector('[data-fitness-edit]').onclick = () => showEditor(state, owner, now, selected);
    const reorganize = area.querySelector('[data-fitness-reorganize]');
    if(reorganize) reorganize.onclick = () => showGymWeek(state, owner, now, selected);

    area.querySelectorAll('[data-fitness-block]').forEach(article => {
      const block = blocks.find(item => item.id === article.dataset.fitnessBlock);
      const check = article.querySelector('[data-fitness-check]');
      if(check && !check.disabled) check.onchange = () => act(block, 'done', check.checked);
      const expand = article.querySelector('[data-fitness-expand]');
      if(expand) expand.onclick = () => {
        const list = article.querySelector('.fitness-exercises');
        list.hidden = !list.hidden;
        if(list.hidden) expanded.delete(block.id);
        else expanded.add(block.id);
        expand.setAttribute('aria-expanded', String(!list.hidden));
      };
      const button = article.querySelector('[data-fitness-menu]');
      if(!button) return;
      const menu = article.querySelector('.fitness-actions');
      let menuScroll = 0;
      button.onclick = () => {
        if(!menu.hidden){ closeMenu(menu, button); return; }
        area.querySelectorAll('.fitness-actions:not([hidden])').forEach(other =>
          closeMenu(other, other.closest('article').querySelector('[data-fitness-menu]')));
        menuScroll = window.scrollY;
        menu.hidden = false;
        button.setAttribute('aria-expanded', 'true');
      };
      article.onkeydown = event => {
        if(event.key === 'Escape' && !menu.hidden){
          closeMenu(menu, button);
          button.focus();
        }
      };
      const partial = menu.querySelector('[data-fitness-partial]');
      if(partial) partial.onclick = () => act(block, 'partial', !block.partial, menuScroll);
      const skip = menu.querySelector('[data-fitness-skip]');
      if(skip) skip.onclick = () => act(block, 'skip', undefined, menuScroll);
      const move = menu.querySelector('[data-fitness-move]');
      if(!move) return;
      const form = menu.querySelector('form');
      move.onclick = () => { form.hidden = !form.hidden; if(!form.hidden) form.querySelector('input').focus(); };
      form.onsubmit = event => {
        event.preventDefault();
        act(block, 'reschedule', form.querySelector('input').value, menuScroll);
      };
    });
  }
  function showGymWeek(state, owner, date, selected){
    const week = gymWeek(state, date);
    const availability = new Set(week.available);
    const drafts = week.sessions.map(block => ({
      ...block, target: block.status === 'skipped' ? 'skip' : availability.has(block.date) && block.status === 'scheduled' ? block.date : ''
    }));
    const baseline = new Map(drafts.map(block => [block.id, { ...block }]));
    area.innerHTML = `<button class="btn-link back-link" type="button" data-fitness-back>‹ Fitness</button>
      <h1 class="fitness-title">Reorganizar esta semana</h1>
      <p class="fitness-date">${esc(shortDate(week.from))} – ${esc(shortDate(week.to))}</p>
      <form class="fitness-editor">
        <fieldset class="fitness-availability"><legend>Días disponibles</legend>${week.available.map(day =>
          `<label><input type="checkbox" value="${day}" checked> ${esc(longDate(day))}</label>`
        ).join('')}</fieldset>
        <div class="fitness-blocks" data-fitness-draft></div>
        <button class="btn-ghost" type="button" data-fitness-add>Agregar sesión para esta semana</button>
        <p class="fitness-note" data-fitness-message role="status"></p>
        <button class="btn-primary" type="submit" style="--cat-color:var(--c-gym)">Guardar esta semana</button>
      </form>`;
    const form = area.querySelector('form');
    const fields = form.querySelector('[data-fitness-draft]');
    const message = form.querySelector('[data-fitness-message]');

    function dayOptions(block){
      return [...availability].sort().map(day => `<option value="${day}" ${block.target === day ? 'selected' : ''}>${esc(longDate(day))}</option>`).join('');
    }

    function draftRows(){
      fields.innerHTML = drafts.map((block, index) => `<fieldset class="fitness-block fitness-draft">
        <legend>${esc(block.custom ? 'Sesión adicional' : block.title || 'Gimnasio')}</legend>
        ${block.done || block.partial ? `<small>${esc(longDate(block.date))} · ${block.done ? 'Completada' : 'Parcial'}</small>` : `
          ${!block.custom ? `<small class="fitness-week-origin">${esc(longDate(block.date))}${block.status === 'skipped' ? ' · Omitida' : ''}</small>` : ''}
          <div class="field"><label for="gymDay${index}">Asignar a</label><select id="gymDay${index}" data-gym-target>
            <option value="">${block.custom ? 'Elige un día' : 'Sin cambios'}</option>${dayOptions(block)}
            ${block.custom ? '' : `<option value="skip" ${block.target === 'skip' ? 'selected' : ''}>Omitir esta semana</option>`}
          </select></div>
          ${block.materialized ? '' : `<details class="fitness-week-meta" ${block.custom ? 'open' : ''}>
            <summary>Nombre y cardio</summary>
            <div class="field"><label for="gymTitle${index}">Nombre de la sesión</label><input type="text" id="gymTitle${index}" value="${attr(block.title)}" maxlength="80" data-gym-title></div>
            ${cardioInputs(block, 'gymCardio'+index)}
          </details>`}
          ${block.custom ? '<button class="btn-link" type="button" data-gym-remove>Quitar sesión adicional</button>' : ''}`}
      </fieldset>`).join('') || '<p class="fitness-empty">Sin sesiones de gimnasio esta semana.</p>';
      [...fields.querySelectorAll('fieldset')].forEach((node, i) => {
        const block = drafts[i];
        node.oninput = ({ target }) => {
          if(target.hasAttribute('data-gym-target')) block.target = target.value;
          if(target.hasAttribute('data-gym-title')) block.title = target.value.trim();
          if(target.hasAttribute('data-cardio')) block.cardio = readCardio(node);
        };
        const remove = node.querySelector('[data-gym-remove]');
        if(remove) remove.onclick = () => { drafts.splice(i, 1); draftRows(); };
      });
    }

    form.querySelector('.fitness-availability').onchange = ({ target }) => {
      if(target.checked) availability.add(target.value);
      else{
        availability.delete(target.value);
        drafts.forEach(block => { if(block.target === target.value) block.target = ''; });
      }
      draftRows();
    };
    form.querySelector('[data-fitness-add]').onclick = () => {
      drafts.push({ ...newFitnessBlock('gym'), custom:true, target:'' });
      draftRows();
      fields.querySelector('fieldset:last-child select').focus();
    };
    area.querySelector('[data-fitness-back]').onclick = () => render(selected);
    form.onsubmit = async event => {
      event.preventDefault();
      const changes = drafts.filter(block => {
        const original = baseline.get(block.id);
        return block.custom || !block.done && !block.partial && block.target && (block.target !== original.target ||
          block.target !== 'skip' && (block.title !== original.title || cardioLine(block) !== cardioLine(original) || partialCardio(block.cardio)));
      });
      if(date !== today()) { message.textContent = 'La fecha cambió. Vuelve a abrir el organizador.'; return; }
      if(changes.some(block => block.target !== 'skip' && (!block.title || !block.target || partialCardio(block.cardio)))){
        message.textContent = 'Elige un día y escribe el nombre de cada sesión. Si añades cardio, completa los tres campos.';
        return;
      }
      if(!changes.length){ await render(selected); return; }
      const controls = [...area.querySelectorAll('select, button, input')];
      controls.forEach(control => { control.disabled = true; });
      message.textContent = 'Guardando…';
      try{
        await saveGymWeek(owner, date, changes, state.revision);
        if(userId() === owner){ await render(selected); notify('Semana reorganizada'); }
      }catch(err){
        controls.forEach(control => { control.disabled = false; });
        message.textContent = err.message || 'No se pudo guardar esta semana.';
      }
    };
    draftRows();
  }

  function showEditor(state, owner, date, selected){
    const plan = fitnessWeek(state, date).map(blocks => blocks.map(block => ({ ...block, details: editableDetails(block) })));
    let weekday = (new Date(`${date}T12:00:00`).getDay() + 6) % 7;
    area.innerHTML = `<button class="btn-link back-link" type="button" data-fitness-back>‹ Fitness</button>
      <h1 class="fitness-title">Planificación semanal</h1>
      <form class="fitness-editor">
        <div class="field"><label for="fitnessWeekday">Día de la semana</label><select id="fitnessWeekday">${FITNESS_DAYS.map((name, i) => `<option value="${i}">${esc(name)}</option>`).join('')}</select></div>
        <div class="field"><label for="fitnessStart">Aplicar plantilla</label><select id="fitnessStart"><option value="">Próximo día sin cambios registrados</option><option value="${addFitnessDays(date, 7-fitnessWeekday(date))}">Próximo lunes</option></select></div>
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
        <div class="field" ${block.type === 'gym' ? 'hidden' : ''}><label for="fitnessDetails${i}">Ejercicios e instrucciones</label><textarea id="fitnessDetails${i}" data-fitness-field="details" placeholder="Ejercicio · series, repeticiones o tiempo" rows="4" maxlength="4000">${esc(block.details)}</textarea></div>
        <details class="fitness-week-meta" data-template-cardio ${block.type === 'gym' ? '' : 'hidden'}><summary>Cardio de la sesión y notas</summary>${cardioInputs(block,'templateCardio'+i)}<div class="field"><label for="gymNote${i}">Nota de la sesión</label><input type="text" id="gymNote${i}" maxlength="180" value="${attr(block.gymNote || '')}" data-fitness-field="gymNote"></div></details>
        <label class="fitness-optional"><input type="checkbox" data-fitness-field="optional" ${block.optional ? 'checked' : ''}> Opcional</label>
        <button class="btn-link" type="button" data-fitness-remove>Quitar bloque</button>
      </fieldset>`).join('') || '<p class="fitness-empty">Día de descanso</p>';

      [...fields.querySelectorAll('fieldset')].forEach((fieldset, i) => {
        const block = plan[weekday][i];
        fieldset.oninput = ({ target }) => {
          if(target.hasAttribute('data-cardio')) block.cardio = readCardio(fieldset);
          const field = target.dataset.fitnessField;
          if(!field) return;
          block[field] = field === 'optional' ? target.checked : target.value;
          if(field === 'type'){
            fieldset.querySelector('textarea').parentElement.hidden = target.value === 'gym';
            fieldset.querySelector('[data-template-cardio]').hidden = target.value !== 'gym';
          }
        };
        fieldset.querySelector('[data-fitness-remove]').onclick = () => {
          plan[weekday].splice(i, 1);
          renderDraft();
        };
      });
    }

    picker.onchange = () => { weekday = Number(picker.value); renderDraft(); };
    form.querySelector('[data-fitness-add]').onclick = () => {
      plan[weekday].push(newFitnessBlock('gym'));
      renderDraft();
      fields.querySelector('fieldset:last-child select').focus();
    };
    area.querySelector('[data-fitness-back]').onclick = () => render(selected);
    form.onsubmit = async event => {
      event.preventDefault();
      const incompleteCardio = plan.findIndex(blocks => blocks.some(block => block.type === 'gym' && partialCardio(block.cardio)));
      if(incompleteCardio !== -1){
        weekday = incompleteCardio;
        picker.value = weekday;
        renderDraft();
        message.textContent = 'Completa modalidad, duración e intensidad para guardar el cardio.';
        return;
      }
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
        const start = form.querySelector('#fitnessStart').value || currentDate;
        const saved = await saveFitnessPlan(owner, currentDate, plan, state.plan, start);
        if(userId() === owner){ await render(selected); notify(saved.effective > currentDate ? 'Plantilla programada desde el ' + shortDate(saved.effective) : 'Semana guardada'); }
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
    expanded.clear();
    area.replaceChildren();
  }

  return { render, clear };
}
