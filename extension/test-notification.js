// Shared by the options page and the popup: "Send test notification" button + hint.
import { send } from './ui-common.js';

export const HINT = "Didn't see it in the bottom-right corner? On Windows: Settings > System > Notifications, turn on Google Chrome and turn off Do not disturb. On Mac: System Settings > Notifications > Google Chrome.";

export function bindTestNotification(btn, hint) {
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    const r = await send({ cmd: 'testNotification' });
    btn.disabled = false;
    hint.style.display = '';
    hint.classList.toggle('bad', !r.ok);
    hint.textContent = r.ok ? HINT : `${r.error || 'Could not send the test notification'} ${HINT}`;
  });
}
