import { API, $, tampilPesan, themeScript, showLoading, hideLoading } from './utils_script.js'
import { apiPost } from './api_script.js';

themeScript();

async function init() {
  const res = await fetch(`${API}/me`);
  if (res.ok) return (location.href = '/home');
}
init();

const form = $('formRegister');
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

  if ($('password').value !== $('pwConfirm').value) {
    $('pwConfirm').value = '';
    tampilPesan($('pesan'), 'Password isnt the same!');

    return;
  }

  showLoading('Registering...');
  try {
    
    const data = await apiPost(`${API}/register`, { 
      username: $('username').value.trim(),
      email: $('email').value.trim(),
      password: $('password').value
     });
    if (data.needsVerification) {
      sessionStorage.setItem('pendingEmail', data.email);
      location.href = '/verify';
    } 

  } catch (error) {
    hideLoading();
    updateButton();
    tampilPesan($('pesan'), error.message);
  }

});