// Basit yerel oturum (Z1). Gerçek bir sunucu kimlik doğrulaması değildir:
// kullanıcı adı yalnızca bu tarayıcıdaki tuvalleri birbirinden ayırır.
const SESSION_KEY = 'aicanvas:session';
const NAME_RE = /^[\p{L}\p{N}_.-]{2,24}$/u;

export function isValidUsername(name) {
  return typeof name === 'string' && NAME_RE.test(name.trim());
}

export function getSession() {
  try {
    const u = localStorage.getItem(SESSION_KEY);
    return u && isValidUsername(u) ? u : null;
  } catch {
    return null;
  }
}

export function login(name) {
  const u = String(name ?? '').trim();
  if (!isValidUsername(u)) return null;
  try {
    localStorage.setItem(SESSION_KEY, u);
  } catch {
    return null;
  }
  return u;
}

export function logout() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* yoksay */
  }
}
