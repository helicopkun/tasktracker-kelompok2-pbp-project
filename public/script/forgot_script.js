import { API, $ } from "./utils_script.js";
import { apiPost } from "./api_script.js";

const sendBtn = $('sendBtn');
const emailInput = $('email');

function showMessage(text, type = '') {
  const el = $('message');
  el.textContent = text;
  el.className = type;
}

const errorText = (err) =>
  err instanceof TypeError ? 'Connection problem. Check your internet and try again.' : err.message;

sendBtn.onclick = async () => {
  const email = emailInput.value.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    showMessage('Enter a valid email address.', 'error');
    emailInput.focus();
    return;
  }

  sendBtn.disabled = true;
  sendBtn.textContent = 'Sending...';
  showMessage('');

  try {
    await apiPost(`${API}/forgot-password`, { email });
    sessionStorage.setItem('pendingEmail', email);
    location.href = '/verify?action=reset';
  } catch (err) {
    showMessage(errorText(err), 'error');
    sendBtn.disabled = false;
    sendBtn.textContent = 'Send code';
  }
};

emailInput.addEventListener('input', () => showMessage(''));
emailInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') sendBtn.click();
});