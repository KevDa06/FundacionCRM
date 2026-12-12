function decodificarPayloadJwt(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3 || !parts[1]) return null;

  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4;
    const padded = pad ? base64 + '='.repeat(4 - pad) : base64;

    let jsonStr = '';
    if (typeof atob === 'function') {
      jsonStr = atob(padded);
    } else if (typeof globalThis !== 'undefined' && globalThis.Buffer) {
      jsonStr = globalThis.Buffer.from(padded, 'base64').toString('utf8');
    } else {
      return null;
    }

    const parsed = JSON.parse(jsonStr);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_e) {
    return null;
  }
}

/**
 * Detecta si una clave corresponde a una llave privilegiada de servidor (`service_role`, `supabase_admin` o `sb_secret_`).
 * Estas llaves jamás deben aceptarse ni almacenarse en el navegador.
 */
export function esClavePrivilegiadaSupabase(key) {
  if (!key || typeof key !== 'string') return false;
  const clean = key.trim();
  const lower = clean.toLowerCase();

  if (lower.startsWith('sb_secret_') || lower.includes('service_role') || lower.includes('supabase_admin')) {
    return true;
  }

  const payload = decodificarPayloadJwt(clean);
  if (payload && typeof payload.role === 'string') {
    const rolJwt = payload.role.trim().toLowerCase();
    if (rolJwt === 'service_role' || rolJwt === 'supabase_admin') {
      return true;
    }
  }

  return false;
}

// Solo altas y restablecimientos. No transformar las credenciales de inicio de sesión.
export function validarNuevaPassword(valor) {
  if (typeof valor !== 'string' || Array.from(valor).length < 8) {
    return 'La contraseña debe tener al menos 8 caracteres.';
  }
  if (new TextEncoder().encode(valor).length > 72) {
    return 'La contraseña supera el límite de 72 bytes en UTF-8.';
  }
  return '';
}
