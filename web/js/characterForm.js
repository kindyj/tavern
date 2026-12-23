// The "who are you playing" fields, shared by the create and join forms.

import { api, el } from './api.js';

/** Fill `container` with name, class and description fields. Returns a function that reads them. */
export async function mountCharacterForm(container) {
  const pregens = await api.pregens();
  const name = el('input', { type: 'text', id: 'char-name', maxlength: '24', autocomplete: 'off', placeholder: 'Mira, Orrin, Brakka…', required: true });
  const description = el('input', { type: 'text', id: 'char-desc', maxlength: '160', autocomplete: 'off', placeholder: 'a retired sailor who is afraid of the dark' });
  const picker = el('div', { class: 'pregens', role: 'radiogroup', 'aria-label': 'Character' },
    pregens.map((p, i) => el('label', { class: 'choice' },
      el('input', { type: 'radio', name: 'classId', value: p.classId, checked: i === 0 }),
      el('b', {}, p.className),
      el('small', {}, p.blurb),
      el('div', { class: 'stats' }, `HP ${p.maxHp} · AC ${p.ac}`),
    )));
  container.append(
    el('div', { class: 'field' }, el('label', { for: 'char-name' }, 'Character name'), name),
    el('div', { class: 'field' }, el('label', {}, 'Character'), picker),
    el('div', { class: 'field' }, el('label', { for: 'char-desc' }, 'One line about them (optional)'), description),
  );
  return () => ({
    name: name.value,
    classId: picker.querySelector('input:checked').value,
    description: description.value,
  });
}
