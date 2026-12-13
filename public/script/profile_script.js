import { API, $, themeScript} from './utils_script.js'
import { sidebar_script, checkLogin, loadUsername, loadTeam, clearSession } from './page_script.js'
import { handleError, apiPut } from './api_script.js';


themeScript();
sidebar_script();

async function startPage() {
  loadUsername();
  loadTeam();

  try {
    await checkLogin();


    lucide.createIcons();

    
    $('btnLogout').addEventListener('click', async () => {
        await fetch(`${API}/logout`, {
          method: 'POST'
        });
        clearSession();
        location.href = '/index';
    });
  } catch (err) {
    handleError(err);   // should redirect to login for 401
  }
}

startPage();