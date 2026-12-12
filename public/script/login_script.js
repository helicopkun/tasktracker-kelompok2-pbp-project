import { API, $, tampilPesan, themeScript, showLoading, hideLoading } from './utils_script.js';
import { apiPost } from './api_script.js';

themeScript();

async function init() {
  const res = await fetch(`${API}/me`);
  if (res.ok) return (location.href = '/home');
}
init();

const form = $('formLogin');
const btn = form.querySelector('button[type="submit"]');

function updateButton() {
  btn.disabled = !form.checkValidity();
}

form.addEventListener('input', updateButton);
form.addEventListener('reset', () => setTimeout(updateButton));
updateButton();

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  tampilPesan($('pesan'), '');
  btn.disabled = true;
  showLoading('Logging in...');

  try {
    const data = await apiPost(`${API}/login`, { 
      username: $('username').value.trim(),
      password: $('password').value
     });
    if (data.needsVerification) {
      sessionStorage.setItem('pendingEmail', data.email);
      location.href = '/verify';
    } else {
      location.href = '/home';
    }
  } catch (error) {
    hideLoading();
    updateButton();
    tampilPesan($('pesan'), error.message);
  }
});