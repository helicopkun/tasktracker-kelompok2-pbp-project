import { API ,$ } from "./utils_script.js";
import { apiPost } from "./api_script.js";

let resetToken = null;
const isReset = new URLSearchParams(location.search).get('action') === 'reset';
const email = sessionStorage.getItem('pendingEmail');
if (!email) location.href = isReset ? '/forgot' : '/login';

$('emailText').textContent = email;

const verifyBtn = $('verifyBtn');
const resendBtn = $('resendBtn');
const otp = $('otp');

function showMessage(text, type = '') {
  const el = $('message');
  el.textContent = text;
  el.className = type;
}

// fetch() throws a TypeError when the server can't be reached
const errorText = (err) =>
  err instanceof TypeError ? 'Connection problem. Check your internet and try again.' : err.message;

function showResetView() {
  $('verifyView').hidden = true;
  $('resetView').hidden = false;
}

verifyBtn.onclick = async () => {
  const code = otp.value.trim();
  if (code.length !== 6) {
    showMessage('Enter all 6 digits of your code.', 'error');
    otp.focus();
    return;
  }

  verifyBtn.disabled = true;
  verifyBtn.textContent = 'Verifying...';
  showMessage('');

  try {
    const res = await apiPost(`${API}/verify-otp`, { email, code });
    const isReset = new URLSearchParams(location.search).get('action') === 'reset';

    if (isReset) {
      resetToken = res.resetToken;   // short-lived token issued by the server
      showMessage('');
      showResetView();
      $('newPassword').focus();
    } else {
      sessionStorage.removeItem('pendingEmail');
      showMessage('Email verified. Taking you to your workspace...', 'success');
      location.href = '/home';
    }
  } catch (err) {
    showMessage(errorText(err), 'error');
    verifyBtn.disabled = false;
    verifyBtn.textContent = 'Verify Email';
  }
};

otp.addEventListener('input', () => showMessage(''));
otp.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') verifyBtn.click(); // ignored while the button is disabled
});

function startCountdown(seconds) {
  const end = Date.now() + seconds * 1000;
  const tick = () => {
    const left = Math.ceil((end - Date.now()) / 1000);
    if (left > 0) {
      resendBtn.textContent = `Resend in ${left}s`;
      setTimeout(tick, 1000);
    } else {
      resendBtn.textContent = 'Resend code';
      resendBtn.disabled = false;
    }
  };
  tick();
}

resendBtn.onclick = async () => {
  resendBtn.disabled = true; // block double requests
  resendBtn.textContent = 'Sending...';
  showMessage('');

  try {
    await apiPost(`${API}/resend-otp`, { email });
    showMessage('A new code was sent.', 'success');
    startCountdown(60);
  } catch (err) {
    showMessage(errorText(err), 'error');
    resendBtn.textContent = 'Resend code';
    resendBtn.disabled = false;
  }
};

const resetBtn = $('resetBtn');

function showResetMessage(text, type = '') {
  const el = $('resetMessage');
  el.textContent = text;
  el.className = type;
}

resetBtn.onclick = async () => {
  const password = $('newPassword').value;
  const confirm = $('confirmPassword').value;

  if (password !== confirm) return showResetMessage('Passwords do not match.', 'error');

  resetBtn.disabled = true;
  resetBtn.textContent = 'Saving...';
  showResetMessage('');

  try {
    await apiPost(`${API}/reset-password`, { email, resetToken, password });
    sessionStorage.removeItem('pendingEmail');
    showResetMessage('Password updated. Redirecting to login...', 'success');
    setTimeout(() => (location.href = '/login'), 1500);
  } catch (err) {
    showResetMessage(errorText(err), 'error');
    resetBtn.disabled = false;
    resetBtn.textContent = 'Reset password';
  }
};

$('confirmPassword').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') resetBtn.click();
});