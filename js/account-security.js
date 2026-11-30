import { authenticatorStatus, beginAuthenticator, finishAuthenticator, signOutOfCognito } from './cognito-auth.js';
const button = document.getElementById('account-mfa-start');
const status = document.getElementById('account-mfa-status');
const dialog = document.getElementById('account-mfa-dialog');
const form = document.getElementById('account-mfa-form');
const key = document.getElementById('account-mfa-key');
const code = document.getElementById('account-mfa-code');
const error = document.getElementById('account-mfa-error');
const submit = form.querySelector('[type=submit]');
const cancel = document.getElementById('account-mfa-cancel');
let busy = false;
async function refresh() {
  button.disabled = true;
  try {
    const enabled = await authenticatorStatus();
    status.textContent = enabled ? 'Enabled' : 'Not enabled';
    button.hidden = enabled;
    button.disabled = false;
  } catch (_) {
    status.textContent = 'Unable to check verification status. Refresh to retry.';
  }
}
button.addEventListener('click', async () => {
  button.disabled = true;
  try {
    const result = await beginAuthenticator();
    if (!result.SecretCode) throw new Error();
    key.textContent = result.SecretCode;
    dialog.showModal();
    code.focus();
  } catch (_) {
    status.textContent = 'Unable to start setup. Try again.';
    button.disabled = false;
  }
});
code.addEventListener('input', () => { code.value = code.value.replace(/[^0-9]/g, '').slice(0, 6); });
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy || !/^[0-9]{6}$/.test(code.value)) return;
  busy = true; submit.disabled = true; cancel.disabled = true;
  error.textContent = '';
  try {
    await finishAuthenticator(code.value);
    dialog.close();
    status.textContent = 'Enabled. Signing out for a fresh login…';
    button.hidden = true;
    await signOutOfCognito();
    window.location.replace('index.html');
  } catch (_) {
    error.textContent = 'Unable to verify or enable the authenticator. Check the code and try again.';
  } finally { busy = false; submit.disabled = false; cancel.disabled = false; }
});
cancel.addEventListener('click', () => { if (!busy) dialog.close(); });
dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
dialog.addEventListener('close', () => { key.textContent = ''; form.reset(); error.textContent = ''; button.disabled = false; button.focus(); });
refresh();
