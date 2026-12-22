// Offi login, shared by all pages: decrypts offi/trends.enc.json with the password and keeps it for this browser tab.
// The page listens for the outcome with rbLogin.onChange(fn); fn gets the decrypted data, or null after logging out.
const rbLogin = (() => {
  const KEY = 'rb-offi', subs = []; let dlg = null;
  const stored = () => { try { return sessionStorage.getItem(KEY); } catch (e) { return null; } };
  const tell = (d) => { for (const f of subs) f(d); };
  async function unlock(pw) {
    const r = await fetch('offi/trends.enc.json?x=' + Date.now()); if (!r.ok) throw new Error('no data'); const f = await r.json();
    const u = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0)), sub = crypto.subtle;
    const base = await sub.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
    const key = await sub.deriveKey({ name: 'PBKDF2', salt: u(f.salt), iterations: f.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const plain = await sub.decrypt({ name: 'AES-GCM', iv: u(f.iv) }, key, u(f.data));
    const d = JSON.parse(new TextDecoder().decode(plain));
    try { sessionStorage.setItem(KEY, pw); } catch (e) {}
    tell(d);
  }
  function logout() { try { sessionStorage.removeItem(KEY); } catch (e) {} tell(null); }
  function open() {
    if (!dlg) {
      dlg = document.createElement('dialog'); dlg.className = 'logindlg'; dlg.setAttribute('aria-labelledby', 'logintitle');
      dlg.innerHTML = '<form id="loginform"><h2 id="logintitle">Offi-Login</h2><input type="password" id="loginpw" placeholder="Passwort" autocomplete="current-password" aria-label="Passwort" required>' +
        '<p class="bad" id="loginerr" role="alert" hidden></p><div class="bar-row"><button class="btn" type="submit" id="loginok">Anmelden</button> <button class="btn small" type="button" id="logincancel">Abbrechen</button></div></form>';
      document.body.appendChild(dlg);
      const q = (id) => dlg.querySelector('#' + id);
      q('logincancel').onclick = () => dlg.close();
      dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) dlg.close(); }); // click next to the box
      q('loginform').onsubmit = async (e) => { e.preventDefault(); const err = q('loginerr'), ok = q('loginok'); err.hidden = true; ok.disabled = true;
        try { await unlock(q('loginpw').value); dlg.close(); }
        catch (x) { err.textContent = x && x.name === 'OperationError' ? 'Falsches Passwort.' : 'Die Offi-Daten konnten nicht geladen werden.'; err.hidden = false; q('loginpw').select(); }
        finally { ok.disabled = false; } };
    }
    dlg.querySelector('#loginpw').value = ''; dlg.querySelector('#loginerr').hidden = true; dlg.showModal();
  }
  // officers who logged in before in this browser tab stay logged in, also on the other pages
  function resume() { const pw = stored(); return pw ? unlock(pw).catch(() => logout()) : Promise.resolve(); }
  return { open, logout, resume, stored, onChange: (f) => subs.push(f) };
})();
