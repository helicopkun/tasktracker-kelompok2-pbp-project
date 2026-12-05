import { API, $, tampilPesan, makeEl, dueText, makeProgress, themeScript, pisahWaktu } from './utils_script.js'
import { sidebar_script, checkLogin, loadUsername, loadTeam } from './page_script.js'
import { handleError } from './api_script.js';
import { loadTasksCard, btnCreateTask } from './taskcard_script.js';


themeScript();
sidebar_script();

async function startPage() {
  loadUsername();
  loadTeam();

  try {
    await checkLogin();


    //Tambahan pageload
    loadTasksCard();
    btnCreateTask();
  } catch (err) {
    handleError(err);   // should redirect to login for 401
  }
}

startPage();



$('btnLogout').addEventListener('click', async () => {
    await fetch(`${API}/logout`, {
      method: 'POST'
    });
    clearSession();
    location.href = '/index';
});








