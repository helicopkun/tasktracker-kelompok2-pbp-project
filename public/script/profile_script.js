import { API, $, themeScript, tampilPesan, showLoading, hideLoading} from './utils_script.js'
import { sidebar_script, checkLogin, loadUsername, loadTeam, clearSession, showWarningPopup } from './page_script.js'
import { handleError, apiPut, apiPost } from './api_script.js';


themeScript();
sidebar_script();

async function startPage() {
  loadUsername();
  loadTeam();

  try {
    await checkLogin();


    lucide.createIcons();
    
    $('usernameForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const newUsername = $('newUsername').value.trim();

      if (newUsername == localStorage.getItem('username')) {
        tampilPesan($('usernameMessage'), 'Please select a different name');
        return;
      }


      const ok = await showWarningPopup(`You want to change your username to ${newUsername} (You may change it again)`);
      if (ok) {
        let newName;
        try {
          showLoading()
          const data = await apiPost(`${API}/change-username`, { newUsername });
          newName = data.username;
        } catch (err) {
          tampilPesan($('usernameMessage'), err.message);
        }  finally {
          hideLoading();
          $('profileUsername').textContent = newName;
          loadUsername({force:true});
        }
      }
    });
    
    $('btnLogout').addEventListener('click', async () => {
      const ok = await showWarningPopup('You want to log out');
      if (ok) {
        await fetch(`${API}/logout`, {
          method: 'POST'
        });
        clearSession();
        location.href = '/index';
      }
    });
  } catch (err) {
    handleError(err);   // should redirect to login for 401
  }
}

startPage();


let successTimer;

function showSuccess(text) {
  const el = $('pageSuccess');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(successTimer);
  successTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

function clearUsernameMessage() {
  const msg = $('usernameMessage');
  msg.textContent = '';
  msg.hidden = true;
}

// Clear stale errors whenever the panel is opened or cancelled
$('btnEditUsername').addEventListener('click', clearUsernameMessage);
$('btnCancelUsername').addEventListener('click', clearUsernameMessage);

$('usernameForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearUsernameMessage();                      // remove old error on every submit

  const newUsername = $('newUsername').value.trim();

  if (!newUsername) {
    tampilPesan($('usernameMessage'), 'Username cannot be empty');
    return;
  }
  if (newUsername === localStorage.getItem('username')) {
    tampilPesan($('usernameMessage'), 'Please select a different name');
    return;
  }

  const ok = await showWarningPopup(
    `You want to change your username to ${newUsername} (You may change it again)`
  );
  if (!ok) return;

  try {
    showLoading();
    const data = await apiPost(`${API}/change-username`, { newUsername });

    // Success: only update the UI here, not in `finally`
    $('profileUsername').textContent = data.username;
    $('summaryUsername').textContent = data.username;
    $('profileAvatar').textContent = data.username.slice(0, 2).toUpperCase();
    localStorage.setItem('username', data.username);
    loadUsername({ force: true });

    clearUsernameMessage();
    $('btnCancelUsername').click();            // closes the panel via the existing handler
    showSuccess(data.pesan || 'Username changed successfully');
  } catch (err) {
    tampilPesan($('usernameMessage'), err.message);   // panel stays open so they can retry
  } finally {
    hideLoading();
  }
});


(function () {
            const dateEl = document.getElementById('currentDate');
            const timeEl = document.getElementById('currentTime');
            function updateClock() {
                const now = new Date();
                if (dateEl) {
                    dateEl.textContent = now.toLocaleDateString('en-US', {
                        weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'
                    });
                }
                if (timeEl) {
                    timeEl.textContent = now.toLocaleTimeString('en-GB', {
                        hour: '2-digit', minute: '2-digit'
                    });
                }
            }
            updateClock();
            setInterval(updateClock, 15000);

            // Sinkronisasi nama & avatar awal dari localStorage
            const rawUser = localStorage.getItem('username');
            const displayUser = (rawUser && rawUser !== 'null' && rawUser !== 'undefined') ? rawUser : 'Username';
            document.getElementById('username').textContent = displayUser;
            document.getElementById('profileUsername').textContent = displayUser;
            document.getElementById('summaryUsername').textContent = displayUser;
            document.getElementById('profileAvatar').textContent = displayUser.slice(0, 2).toUpperCase();

            // Daftar tim di sidebar & ringkasan
            try {
                const teams = JSON.parse(localStorage.getItem('teams') || '[]');
                const countLabel = `${teams.length} ${teams.length === 1 ? 'Team' : 'Teams'}`;
                document.getElementById('profileTeamCount').textContent = countLabel;
                document.getElementById('summaryTeams').textContent = teams.length ? `Personal + ${countLabel}` : 'Personal';
            } catch {}

            // Toggle inline edit username saat ikon pena diklik
            const btnEdit = document.getElementById('btnEditUsername');
            const btnCancel = document.getElementById('btnCancelUsername');
            const panel = document.getElementById('usernameEditPanel');
            const inputUser = document.getElementById('newUsername');

            function setEditOpen(open) {
                panel.hidden = !open;
                btnEdit.setAttribute('aria-expanded', String(open));
                btnEdit.classList.toggle('is-active', open);
                if (open) {
                    inputUser.value = document.getElementById('profileUsername').textContent.trim();
                    inputUser.focus();
                    inputUser.select();
                }
            }

            btnEdit.addEventListener('click', () => setEditOpen(panel.hidden));
            btnCancel.addEventListener('click', () => setEditOpen(false));

        })();