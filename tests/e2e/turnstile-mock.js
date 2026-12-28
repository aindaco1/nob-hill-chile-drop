// Deterministic provider stand-in. Real Cloudflare rendering is checked separately.
export async function mockTurnstile(page, { autoSolve = true, blocked = false } = {}) {
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js?*', async route => {
    if (blocked) return route.abort();
    await route.fulfill({ contentType: 'application/javascript', body: `
      (() => {
        let sequence = 0;
        const widgets = new Map();
        function background(id) {
          const w = widgets.get(id);
          w.frame.hidden = w.options.appearance === 'interaction-only';
          return w;
        }
        function solve(id) {
          const w = widgets.get(id);
          w.expired = false;
          w.options.callback('test:' + w.options.action + ':' + crypto.randomUUID());
        }
        function start(id) {
          const w = background(id);
          w.expired = false;
          if (${autoSolve}) return queueMicrotask(() => solve(id));
          w.options['before-interactive-callback']?.();
          w.frame.hidden = false;
        }
        window.__turnstileTest = { widgets, solve,
          expire(id) { const w = background(id); w.expired = true; w.options['expired-callback'](); },
          error(id) { background(id).options['error-callback']('test-error'); }
        };
        window.turnstile = {
          render(container, options) {
            const id = String(++sequence);
            const frame = document.createElement('iframe'); frame.title = 'Cloudflare security challenge (test)';
            frame.style.cssText = 'border:0;width:' + (options.size === 'compact' ? '150px;height:140px' : '100%;min-width:300px;height:65px');
            frame.srcdoc = '<html lang="en"><title>Security check</title><body style="background:#232323;color:white;font:14px sans-serif;margin:0;padding:12px"><button type="button">Verify you are human</button><p>Cloudflare · Test widget</p></body></html>';
            frame.addEventListener('load', () => frame.contentDocument.querySelector('button').onclick = () => solve(id));
            container.append(frame); widgets.set(id, { frame, options, expired: false });
            start(id);
            return id;
          },
          reset: start,
          remove(id) { widgets.get(id).frame.remove(); widgets.delete(id); },
          isExpired(id) { return widgets.get(id).expired; }
        };
        window.chileDropTurnstileReady();
      })();` });
  });
}
