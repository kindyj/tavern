// The front page: describe an adventure, pick a character, open a table.

import { api, seats } from './api.js';
import { mountCharacterForm } from './characterForm.js';

const form = document.getElementById('create');
const error = document.getElementById('error');
const submit = form.querySelector('button[type="submit"]');

const readCharacter = await mountCharacterForm(document.getElementById('character')).catch((err) => {
  error.textContent = err.message;
  return null;
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!readCharacter) return;
  error.textContent = '';
  submit.disabled = true;
  try {
    const room = await api.createRoom({
      theme: form.theme.value,
      tone: form.tone.value,
      ...readCharacter(),
    });
    seats.set(room.roomId, room.token);
    location.href = `/r/${room.roomId}`;
  } catch (err) {
    error.textContent = err.message;
    submit.disabled = false;
  }
});
