import { $, API, tampilPesan } from './utils_script.js';
import './inbox_script.js';




// ---------- cache helpers ----------
function readCache(key) {
  const v = localStorage.getItem(key);
  if (!v || v === 'null' || v === 'undefined') return null;
  return v;
}

// ---------- username ----------
function renderUsername(name) {
  $('username').textContent = name;
}

export async function loadUsername({ force = false } = {}) {
  const cached = readCache('username');
  if (cached && !force) {
    renderUsername(cached);
    return;
  }
  try {
    const res = await fetch(`${API}/me`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.pesan || 'Gagal mengambil data');

    renderUsername(data.username);
    localStorage.setItem('username', data.username);
  } catch (err) {
    renderUsername(err.message);          // FIX: was data.pesan (data is out of scope here)
    localStorage.removeItem('username');
  }
}

// ---------- team ----------
const tableTeam = $('dataTeam');

function loadTeamHelper(data) {
  if (data.length === 0) {
    $('pesanTeamTABLE').hidden = false;
    tampilPesan($('pesanTeamTABLE'), 'Belum ada team');
    return;
  }
  displayTeam(data);
  $('pesanTeamTABLE').hidden = true;
}

export async function loadTeam({ force = false } = {}) {
  const cached = readCache('teams');

  // paint from cache right away
  if (cached && !force) {
    try {
      loadTeamHelper(JSON.parse(cached));
    } catch {
      localStorage.removeItem('teams');
    }
  }

  // always check the server
  try {
    const res = await fetch(`${API}/teams`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.pesan || 'Failed to fetch');

    const fresh = JSON.stringify(data);
    if (fresh !== cached) {
      localStorage.setItem('teams', fresh);
      loadTeamHelper(data);
    }
  } catch (error) {
    if (!cached) {
      $('pesanTeamTABLE').hidden = false;
      tampilPesan($('pesanTeamTABLE'), error.message);
      localStorage.removeItem('teams');
    }
  }
}

function displayTeam(data) {
  tableTeam.replaceChildren();
  data.forEach(d => {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    const a = document.createElement('a');
    a.textContent = d.name;
    a.href = `/team?id=${d.id}`;
    td.appendChild(a);
    tr.appendChild(td);
    tableTeam.appendChild(tr);
    });
}

window.addEventListener('storage', (event) => {
  if (event.key === 'username') {
    loadUsername({ force: true });
  }
  if (event.key === 'teams') {
    loadTeam({ force: true});
  }
});


// ---------- auth ----------
export async function checkLogin() {
  const res = await fetch(`${API}/me`);
  if (res.ok) return true;

  const err = new Error('Login check failed');
  err.status = res.status;
  throw err;
}

export function clearSession() {
  localStorage.removeItem('username');
  localStorage.removeItem('teams');
  // add other cached keys here
}


const shell = document.querySelector('.app-shell');

export function sidebar_script() {
  if (shell) {
      const KEY = 'sidebarCollapsed';
      const sidebar = document.getElementById('sidebar');
      const backdrop = document.getElementById('sidebarBackdrop');
      const toggles = document.querySelectorAll('[data-sidebar-toggle]');
      const topToggle = document.querySelector('.topbar [data-sidebar-toggle]');
      const sideToggle = document.querySelector('.sidebar [data-sidebar-toggle]');
      const mobile = window.matchMedia('(max-width: 767.98px)');

      function readCollapsed() {
          try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
      }

      function saveCollapsed(value) {
          try { localStorage.setItem(KEY, value ? '1' : '0'); } catch { /* storage diblokir: abaikan */ }
      }

      function isOpen() {
          return mobile.matches
              ? shell.classList.contains('is-open')
              : !shell.classList.contains('is-collapsed');
      }

      // Sinkronkan aria-expanded, teks tooltip, dan nama menu saat rail ikon
      function render() {
          const open = isOpen();
          const label = open ? 'Close sidebar' : 'Open sidebar';
          toggles.forEach((btn) => {
              btn.setAttribute('aria-expanded', String(open));
              btn.setAttribute('aria-label', label);
              btn.title = label;
          });

          const rail = !mobile.matches && shell.classList.contains('is-collapsed');
          shell.querySelectorAll('.sidebar-link').forEach((link) => {
              const text = link.querySelector('.sidebar-label')?.textContent.trim();
              if (rail && text) link.title = text;
              else link.removeAttribute('title');
          });
      }

      function setDrawer(open) {
          shell.classList.toggle('is-open', open);
          render();
      }

      toggles.forEach((btn) => {
          btn.addEventListener('click', () => {
              if (mobile.matches) {
                  const open = !shell.classList.contains('is-open');
                  setDrawer(open);
                  (open ? sideToggle : topToggle)?.focus();
              } else {
                  const collapsed = shell.classList.toggle('is-collapsed');
                  saveCollapsed(collapsed);
                  render();
              }
          });
      });

      // Tutup drawer: klik latar gelap, tekan Esc, atau pilih tautan/tombol di sidebar
      backdrop?.addEventListener('click', () => setDrawer(false));

      document.addEventListener('keydown', (e) => {
          if (e.key === 'Escape' && mobile.matches && shell.classList.contains('is-open')) {
              setDrawer(false);
              topToggle?.focus();
          }
      });

      sidebar?.addEventListener('click', (e) => {
          if (mobile.matches && e.target.closest('a, .sidebar-add')) setDrawer(false);
      });

      // Pindah ukuran layar: drawer selalu tertutup saat kembali ke desktop
      mobile.addEventListener('change', () => {
          shell.classList.remove('is-open');
          render();
      });

      if (readCollapsed()) shell.classList.add('is-collapsed');
      render();
  }
}


export function showWarningPopup(message) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "confirm-overlay";

    overlay.innerHTML = `
      <div class="confirm-dialog card-surface" role="alertdialog" aria-modal="true" aria-labelledby="confirmTitle">
        <div class="confirm-head">
          <div class="confirm-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
                 stroke-linecap="round" stroke-linejoin="round">
              <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>
              <path d="M12 9v4"/>
              <path d="M12 17h.01"/>
            </svg>
          </div>
          <h3 class="confirm-title" id="confirmTitle">Are you sure?</h3>
        </div>
        <p class="confirm-message"></p>
        <div class="confirm-actions">
          <button type="button" class="btn btn-quiet" data-action="cancel">Cancel</button>
          <button type="button" class="btn confirm-btn-danger" data-action="confirm">Confirm</button>
        </div>
      </div>`;

    // textContent keeps the message safe from HTML injection
    overlay.querySelector("p").textContent = message;

    const close = (result) => {
      document.removeEventListener("keydown", onKey);
      overlay.remove();
      resolve(result);
    };
    const onKey = (e) => {
      if (e.key === "Escape") close(false);
    };

    overlay.addEventListener("click", (e) => {
      const action = e.target.dataset.action;
      if (action === "confirm") close(true);
      else if (action === "cancel" || e.target === overlay) close(false);
    });
    document.addEventListener("keydown", onKey);

    document.body.appendChild(overlay);
    overlay.querySelector('[data-action="cancel"]').focus();
  });
}