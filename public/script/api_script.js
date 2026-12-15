import { $ } from "./utils_script.js";
// ---------- API helper ----------
export async function apiGet(url) {
  const res = await fetch(url, { credentials: 'same-origin' });  // sends the token cookie
  let data = null;
  try { data = await res.json(); } catch { /* empty or non-JSON body */ }

  if (!res.ok) {
    const err = new Error(data?.pesan || 'fetch failed');
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function apiPost(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body)
  });

  let data = null;
  try { data = await res.json(); } catch { /* empty or non-JSON body */ }

  if (!res.ok) {
    const err = new Error(data?.pesan || 'request failed');
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function apiPut(url, body) {
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body)
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty or non-JSON body */ }

  if (!res.ok) {
    const err = new Error(data?.pesan || 'update failed');
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function apiDelete(url, body) {
  const res = await fetch(url, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    ...(body !== undefined && { body: JSON.stringify(body) })
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty or non-JSON body (e.g. 204) */ }

  if (!res.ok) {
    const err = new Error(data?.pesan || 'delete failed');
    err.status = res.status;
    throw err;
  }
  return data;
}

// ---------- Error helper ----------
export function loginUrl() {
    return '/login?next=' + encodeURIComponent(location.pathname + location.search);
}

function showWarning(html) {
    const box = $('pageWarning');
    box.innerHTML = html;
    box.hidden = false;
    $('pageContent').hidden = true;
}

export function handleError(err) {
    if (err.status === 401) {
        showWarning(`You need to log in to view this page. <a href="${loginUrl()}" class="alert-link">Log in</a>`);
    } else if (err.status === 404 || err.status === 400) {
        showWarning('This page does not exist, or your account does not have access to it.');
    } else {
        showWarning('Something went wrong. Please try again.');
    }
}

