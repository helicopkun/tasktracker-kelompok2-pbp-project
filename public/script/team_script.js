import { API, $, tampilPesan, themeScript, showLoading, hideLoading } from './utils_script.js';
import { sidebar_script, checkLogin, loadUsername, loadTeam } from './page_script.js';

themeScript();
sidebar_script();

async function startPage() {
  loadUsername();
  loadTeam();
  
  try {
    await checkLogin();


    //Tambahan pageload
    // const params = new URLSearchParams(location.search);
    // if (params.get('action') === 'new') {
    //   showAddView();
    // } else if (params.has('id')) {
    //   const id = params.get('id');
    //   showDetailView(id);
    // } else {
    //   showListView();
    // }

  } catch (err) {
    handleError(err)
  }
}

startPage();
