const AETHER_BASE = 'http://127.0.0.1:43825';

const appDot = document.getElementById('appDot');
const appState = document.getElementById('appState');
const ytmBadge = document.getElementById('ytmBadge');
const spBadge = document.getElementById('spBadge');
const btnYtm = document.getElementById('btnYtm');
const btnSp = document.getElementById('btnSp');
const msgEl = document.getElementById('msg');

function setMsg(text, kind = '') {
  msgEl.textContent = text;
  msgEl.className = kind;
}

async function refreshStatus() {
  try {
    const resp = await fetch(`${AETHER_BASE}/auth/status`, { cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();

    appDot.classList.add('online');
    appState.textContent = 'Aether Online';

    if (data.ytm && data.ytm.connected) {
      ytmBadge.textContent = data.ytm.account_name || 'Connected';
      ytmBadge.className = 'badge ok';
    } else {
      ytmBadge.textContent = 'Not connected';
      ytmBadge.className = 'badge';
    }

    if (data.spotify && data.spotify.connected) {
      spBadge.textContent = data.spotify.display_name || 'Connected';
      spBadge.className = 'badge ok';
    } else {
      spBadge.textContent = 'Not connected';
      spBadge.className = 'badge';
    }
    return data;
  } catch (_) {
    appDot.classList.remove('online');
    appState.textContent = 'Aether Offline';
    setMsg('Launch the Aether desktop app first, then click Connect.', 'err');
    return null;
  }
}

btnYtm.addEventListener('click', async () => {
  btnYtm.disabled = true;
  setMsg('Reading Chrome YouTube Music session...');
  try {
    const cookies = await chrome.cookies.getAll({ url: 'https://music.youtube.com' });
    const map = new Map();
    for (const c of cookies) {
      if (c.name && c.value) map.set(c.name, c.value);
    }

    const sapisid = map.get('SAPISID') || map.get('__Secure-3PAPISID');
    const hasSession = map.has('SID') || map.has('__Secure-3PSID') || map.has('LOGIN_INFO');

    if (!sapisid || !hasSession) {
      setMsg('No Google session found for YouTube Music. Opening music.youtube.com — sign in there, then click Connect again.', 'err');
      await chrome.tabs.create({ url: 'https://music.youtube.com' });
      return;
    }

    const cookieHeader = Array.from(map.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');

    const resp = await fetch(`${AETHER_BASE}/auth/ytm-browser-connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cookies: cookieHeader, sapisid }),
    });
    const res = await resp.json();
    if (!resp.ok || !res.ok) {
      throw new Error(res.error || `HTTP ${resp.status}`);
    }
    await refreshStatus();
    setMsg(`Connected YouTube Music as ${res.account_name || 'Google Account'}!`, 'ok');
  } catch (err) {
    setMsg(`YouTube Music connect failed: ${err.message || err}`, 'err');
  } finally {
    btnYtm.disabled = false;
  }
});

function waitForTabComplete(tabId, timeoutMs = 12000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }, timeoutMs);
    function listener(updatedId, info) {
      if (updatedId === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
  });
}

btnSp.addEventListener('click', async () => {
  btnSp.disabled = true;
  setMsg('Reading Chrome Spotify session...');
  try {
    const cookies = await chrome.cookies.getAll({ url: 'https://open.spotify.com' });
    const spDcCookie = cookies.find((c) => c.name === 'sp_dc' && c.value);
    if (!spDcCookie) {
      setMsg('Not signed into Spotify in Chrome. Opening open.spotify.com — sign in there, then click Connect again.', 'err');
      await chrome.tabs.create({ url: 'https://open.spotify.com/' });
      return;
    }
    const spDc = spDcCookie.value;

    let tabs = await chrome.tabs.query({ url: 'https://open.spotify.com/*' });
    let tab = tabs[0];
    let createdTab = false;

    if (!tab) {
      tab = await chrome.tabs.create({ url: 'https://open.spotify.com/', active: true });
      createdTab = true;
      setMsg('Opening open.spotify.com to capture live session...');
      await waitForTabComplete(tab.id, 10000);
    }

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      args: [AETHER_BASE, spDc],
      func: (aetherBase, spDcVal) => {
        const CAPTURE_URL = `${aetherBase}/auth/spotify-capture`;
        let sent = false;
        let clientToken = window.__aetherClientToken || null;
        const origFetch = window.__aetherOrigFetch || window.fetch.bind(window);
        window.__aetherOrigFetch = origFetch;

        function postToken(accessToken, ct, expiresAtMs) {
          if (!accessToken || typeof accessToken !== 'string' || accessToken.length <= 40) return;
          if (sent && !ct) return;
          sent = true;
          window.__aetherAccessToken = accessToken;
          if (ct) window.__aetherClientToken = ct;
          origFetch(CAPTURE_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              access_token: accessToken,
              client_token: ct || clientToken || null,
              expires_at_ms: typeof expiresAtMs === 'number' ? expiresAtMs : null,
              sp_dc: spDcVal || null,
            }),
          }).catch(() => {});
        }

        function readHeaders(hdrs) {
          if (!hdrs) return null;
          let auth = null;
          try {
            if (hdrs instanceof Headers) {
              auth = hdrs.get('authorization') || hdrs.get('Authorization');
              const ct = hdrs.get('client-token') || hdrs.get('Client-Token');
              if (ct) clientToken = ct;
            } else if (Array.isArray(hdrs)) {
              for (const p of hdrs) {
                if (!Array.isArray(p) || p.length < 2) continue;
                const k = String(p[0]).toLowerCase();
                if (k === 'authorization') auth = String(p[1]);
                else if (k === 'client-token') clientToken = String(p[1]);
              }
            } else if (typeof hdrs === 'object') {
              for (const k of Object.keys(hdrs)) {
                const lk = k.toLowerCase();
                if (lk === 'authorization') auth = String(hdrs[k]);
                else if (lk === 'client-token') clientToken = String(hdrs[k]);
              }
            }
          } catch (_) {}
          return auth && auth.startsWith('Bearer ') ? auth.slice(7).trim() : null;
        }

        if (window.__aetherAccessToken && window.__aetherClientToken) {
          postToken(window.__aetherAccessToken, window.__aetherClientToken, null);
        }

        if (!window.__aetherHookInstalled) {
          window.__aetherHookInstalled = true;
          window.fetch = function (input, init) {
            let urlStr = '';
            try {
              urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');
              if (urlStr.includes('spotify.com')) {
                const t1 = readHeaders(init && init.headers);
                const t2 = input && typeof input === 'object' && input.headers ? readHeaders(input.headers) : null;
                const tok = t1 || t2;
                if (tok) postToken(tok, clientToken, null);
              }
            } catch (_) {}
            const p = origFetch(input, init);
            if (urlStr.includes('/api/token') || urlStr.includes('get_access_token')) {
              p.then((r) =>
                r.clone().json().then((d) => {
                  if (d && d.accessToken && d.accessToken.length > 40) {
                    postToken(d.accessToken, clientToken, d.accessTokenExpirationTimestampMs || null);
                  }
                }).catch(() => {})
              ).catch(() => {});
            }
            return p;
          };

          const origOpen = XMLHttpRequest.prototype.open;
          const origSet = XMLHttpRequest.prototype.setRequestHeader;
          XMLHttpRequest.prototype.open = function (m, u) {
            this.__aetherU = typeof u === 'string' ? u : '';
            return origOpen.apply(this, arguments);
          };
          XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
            try {
              const ln = String(name).toLowerCase();
              if (ln === 'client-token' && value) clientToken = String(value);
              else if (ln === 'authorization' && typeof value === 'string' && value.startsWith('Bearer ')) {
                if ((this.__aetherU || '').includes('spotify.com')) {
                  postToken(value.slice(7).trim(), clientToken, null);
                }
              }
            } catch (_) {}
            return origSet.apply(this, arguments);
          };
        }

        // Nudge Spotify Web Player SPA to fire an immediate Pathfinder request with Bearer + client-token
        setTimeout(() => {
          if (!sent) {
            const target =
              document.querySelector('a[href="/search"]') ||
              document.querySelector('a[href="/"]') ||
              document.querySelector('button[aria-label="Home"]');
            if (target) target.click();
          }
        }, 450);
      },
    });

    setMsg('Capturing Spotify Web Player session...');
    let connected = false;
    for (let i = 0; i < 16; i++) {
      await new Promise((r) => setTimeout(r, 750));
      const status = await refreshStatus();
      if (status && status.spotify && status.spotify.connected) {
        connected = true;
        setMsg(`Connected Spotify as ${status.spotify.display_name || 'Spotify User'}!`, 'ok');
        break;
      }
      if (i === 5 && !createdTab) {
        // Reload once if SPA tab was completely dormant
        await chrome.tabs.reload(tab.id);
        await waitForTabComplete(tab.id, 8000);
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: 'MAIN',
          args: [AETHER_BASE, spDc],
          func: (aetherBase, spDcVal) => {
            const origFetch = window.fetch.bind(window);
            let ct = null;
            window.fetch = function (input, init) {
              try {
                const h = (init && init.headers) || (input && input.headers);
                if (h) {
                  let auth = h instanceof Headers ? h.get('authorization') : (h.authorization || h.Authorization);
                  const c = h instanceof Headers ? h.get('client-token') : (h['client-token'] || h['Client-Token']);
                  if (c) ct = c;
                  if (auth && auth.startsWith('Bearer ') && auth.length > 47) {
                    origFetch(`${aetherBase}/auth/spotify-capture`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ access_token: auth.slice(7).trim(), client_token: ct, sp_dc: spDcVal }),
                    }).catch(() => {});
                  }
                }
              } catch (_) {}
              return origFetch(input, init);
            };
            const el = document.querySelector('a[href="/"]');
            if (el) el.click();
          },
        });
      }
    }

    if (!connected) {
      setMsg('Click any playlist or Search on the open.spotify.com tab in Chrome — Aether will capture it automatically!', 'err');
    }
  } catch (err) {
    setMsg(`Spotify connect failed: ${err.message || err}`, 'err');
  } finally {
    btnSp.disabled = false;
  }
});

refreshStatus();
