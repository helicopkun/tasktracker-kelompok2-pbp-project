import { API, $, themeScript} from './utils_script.js'
import { sidebar_script, checkLogin, loadUsername, loadTeam } from './page_script.js'
import { handleError } from './api_script.js';
import { loadTasksCard, btnCreateTask } from './taskcard_script.js';
import { apiGet } from './api_script.js';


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

    lucide.createIcons();
    const stats = await apiGet(`${API}/stats`);
    $('statTotal').textContent = stats.total;
    $('statProgress').textContent = stats.in_progress;
    $('statCompleted').textContent = stats.completed;
  } catch (err) {
    handleError(err);   // should redirect to login for 401
  }
}

startPage();










