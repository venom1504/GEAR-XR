// Show the small-screen recommendation once per browser tab session.
const notice = document.getElementById('phoneNotice');
const continueButton = document.getElementById('continueOnPhone');
const screenQuery = window.matchMedia('(max-width: 760px)');
const phoneDevice =
  navigator.userAgentData?.mobile === true ||
  /iPhone|iPod|Android.*Mobile|Mobile.*Android/i.test(navigator.userAgent);
const storageKey = 'gear.phoneNotice.dismissed.v1';
let dismissed = false;
try {
  dismissed = sessionStorage.getItem(storageKey) === '1';
} catch {
  // The notice still works when browser storage is unavailable.
}
function closeNotice(remember) {
  if (remember) {
    dismissed = true;
    try {
      sessionStorage.setItem(storageKey, '1');
    } catch {
      // Retain the in-page choice even if browser storage is disabled.
    }
  }
  if (notice.open) notice.close();
  document.body.classList.remove('phone-notice-open');
}
function updateNotice() {
  if (!phoneDevice && !screenQuery.matches) {
    closeNotice(false);
    return;
  }
  if (!dismissed && !notice.open) {
    notice.showModal();
    document.body.classList.add('phone-notice-open');
  }
}
continueButton.addEventListener('click', () => closeNotice(true));
notice.addEventListener('cancel', (event) => {
  event.preventDefault();
  closeNotice(true);
});
notice.addEventListener('close', () => document.body.classList.remove('phone-notice-open'));
screenQuery.addEventListener('change', updateNotice);
updateNotice();
