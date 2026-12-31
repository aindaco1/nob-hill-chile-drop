import { turnstileOptions } from './turnstile-options.js';
import { request, status } from './api.js';

let scriptPromise;
function loadScript() {
  if (!scriptPromise) scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => fail(), 15000);
    function fail() {
      clearTimeout(timer); script.remove(); scriptPromise = undefined;
      reject(new Error('The security check could not load. Check your connection and retry.'));
    }
    window.chileDropTurnstileReady = () => { clearTimeout(timer); resolve(window.turnstile); };
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=chileDropTurnstileReady';
    script.async = true; script.onerror = fail;
    document.head.append(script);
  });
  return scriptPromise;
}

// Call only on public entry or an anonymous sign-in screen, after clearing URL credentials.
export function setupTurnstile(form, action) {
  const wrapper = form.querySelector('[data-security-check]');
  const container = wrapper.querySelector('[data-turnstile-widget]');
  const feedback = wrapper.querySelector('[data-turnstile-status]');
  const retry = wrapper.querySelector('[data-turnstile-retry]');
  let api, widget, sitekey, token = '', size, starting = false, active = false;
  const prompt = 'Complete the security check before submitting.';
  function say(text, kind = 'info') {
    status(feedback, text, kind);
    retry.hidden = kind !== 'error';
  }
  const pending = () => { token = ''; say('Checking…'); };
  const failed = () => { token = ''; say('The security check could not finish. Please retry.', 'error'); return true; };
  function render() {
    if (!active || !api || !sitekey || !container.getBoundingClientRect().width) return;
    const options = turnstileOptions(container);
    if (widget !== undefined && size === options.size) return;
    if (widget !== undefined) api.remove(widget);
    size = options.size; wrapper.dataset.size = size; pending();
    widget = api.render(container, {
      sitekey, action, theme: 'dark', ...options, 'response-field': false,
      'before-interactive-callback': () => say(prompt),
      callback: value => { token = value; say('Security check complete.', 'success'); },
      'expired-callback': pending, 'timeout-callback': failed, 'error-callback': failed,
      'refresh-expired': 'auto'
    });
  }
  const observer = new ResizeObserver(([entry]) => {
    // Cloudflare can keep its own success badge after a manual check.
    wrapper.toggleAttribute('data-empty', entry.contentRect.height === 0);
    try { render(); } catch { failed(); }
  });
  async function start(config) {
    if (starting || active) return;
    starting = true; say('Loading security check…');
    observer.observe(wrapper);
    try {
      config ||= await request('/api/config');
      if (!config.turnstileSiteKey) throw new Error('Security verification is unavailable. Please retry in a moment.');
      sitekey = config.turnstileSiteKey;
      api = await loadScript();
      if (!form.isConnected) return;
      active = true;
      render();
    } catch (error) { active = false; say(error.message, 'error'); }
    finally { starting = false; }
  }
  function reset() {
    pending();
    if (widget !== undefined) { try { api.reset(widget); } catch { failed(); } }
  }
  function stop() {
    active = false;
    observer.disconnect();
    if (widget !== undefined) {
      try { api.remove(widget); } catch { container.replaceChildren(); }
    }
    widget = undefined;
    token = '';
  }
  retry.addEventListener('click', () => { if (widget !== undefined) reset(); else start(); });
  return {
    start, reset, stop,
    token() {
      if (token && api.isExpired(widget)) pending();
      if (!token) {
        if (!wrapper.offsetHeight) throw new Error('Please wait for the security check and try again.');
        wrapper.scrollIntoView({ block: 'center', behavior: 'auto' });
        throw new Error(prompt);
      }
      return token;
    }
  };
}
