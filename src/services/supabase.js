/**
 * Servicio Central de Supabase
 * Validación rigurosa de credenciales reales vs placeholders/secret keys.
 * Separación estricta entre entorno de producción (fail-closed) y modo Mock local (solo desarrollo / opt-in explícito).
 */
import { createClient } from '@supabase/supabase-js';
import { createMockSupabaseClient } from './mockSupabaseClient.js';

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

/**
 * Determina si una URL y una Anon Key corresponden a un proyecto real y público de Supabase.
 * Rechaza placeholders, URLs malformadas y llaves secretas / service_role.
 */
export function esCredencialSupabaseReal(url, key) {
  if (!url || !key) return false;
  const cleanUrl = String(url).trim().toLowerCase();
  const rawKey = String(key).trim();
  const cleanKey = rawKey.toLowerCase();

  if (!cleanUrl.startsWith('https://') && !cleanUrl.startsWith('http://')) {
    return false;
  }

  const placeholdersUrl = [
    'tu-proyecto',
    'your-project',
    'ejemplo',
    'example.com',
    'placeholder',
    'tu_proyecto',
    'my-project'
  ];
  if (placeholdersUrl.some(p => cleanUrl.includes(p))) {
    return false;
  }

  const placeholdersKey = [
    'tu-anon-key',
    'your-anon-key',
    'anon-key-aqui',
    'placeholder',
    'tu_anon_key',
    'key-aqui'
  ];
  if (placeholdersKey.some(p => cleanKey.includes(p))) {
    return false;
  }

  if (esClavePrivilegiadaSupabase(rawKey)) {
    return false;
  }

  if (rawKey.length < 20) {
    return false;
  }

  try {
    const parsed = new URL(cleanUrl);
    if (!parsed.hostname || (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost')) {
      return false;
    }
  } catch (_e) {
    return false;
  }

  return true;
}

function normalizarUrlSupabase(rawUrl) {
  return String(rawUrl || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/rest\/?$/i, '')
    .replace(/\/+$/, '');
}

function leerEnvRuntime() {
  const getEnv = (key) => {
    if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env[key] !== undefined) {
      return import.meta.env[key];
    }
    if (typeof globalThis !== 'undefined' && globalThis.process?.env && globalThis.process.env[key] !== undefined) {
      return globalThis.process.env[key];
    }
    return '';
  };

  const isTest = typeof globalThis !== 'undefined' && Boolean(
    globalThis.process?.env?.VITEST ||
    globalThis.process?.env?.NODE_ENV === 'test' ||
    globalThis.process?.env?.NODE_TEST_CONTEXT ||
    (Array.isArray(globalThis.process?.execArgv) && globalThis.process.execArgv.includes('--test'))
  );
  const viteProd = typeof import.meta !== 'undefined' && import.meta.env?.PROD === true;
  const viteDev = typeof import.meta !== 'undefined' && import.meta.env?.DEV === true;

  let customUrl = '';
  let customKey = '';
  let forceMock = false;

  // Solo leer overrides locales cuando NO estamos en producción estricta
  if (!(viteProd && !isTest)) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        customUrl = (window.localStorage.getItem('fundacion_custom_supabase_url') || '').trim();
        customKey = (window.localStorage.getItem('fundacion_custom_supabase_key') || '').trim();
        forceMock = window.localStorage.getItem('fundacion_force_mock') === 'true';
      }
    } catch (_e) { /* ignore */ }
  }

  return {
    isProd: Boolean(viteProd && !isTest),
    isDev: Boolean(viteDev),
    isTest,
    envUrl: String(getEnv('VITE_SUPABASE_URL') || '').trim(),
    envKey: String(getEnv('VITE_SUPABASE_ANON_KEY') || '').trim(),
    envEnableMock: String(getEnv('VITE_ENABLE_MOCK') || '').trim().toLowerCase(),
    customUrl,
    customKey,
    forceMock
  };
}

/**
 * Resuelve de forma pura y determinística la configuración activa según entorno.
 * - En producción: ignora overrides de localStorage y jamás activa Mock automáticamente;
 *   requiere credenciales reales o falla en modo fail-closed (a menos que VITE_ENABLE_MOCK==='true').
 * - En desarrollo / tests: permite Mock y overrides locales controlados.
 */
export function resolverConfiguracionEntorno(params = {}) {
  const {
    isProd = false,
    isDev = false,
    isTest = false,
    envUrl = '',
    envKey = '',
    envEnableMock = '',
    customUrl = '',
    customKey = '',
    forceMock = false
  } = params;

  const mockExplicitoEnv = String(envEnableMock).trim().toLowerCase() === 'true';
  const produccionEstricta = Boolean(isProd && !isTest);
  const mockPermitido = Boolean(isTest || isDev || mockExplicitoEnv);

  if (produccionEstricta) {
    if (mockExplicitoEnv) {
      return {
        url: '',
        key: '',
        isReal: false,
        allowMock: true,
        isProd: true,
        source: 'env_mock',
        initError: null
      };
    }

    if (esCredencialSupabaseReal(envUrl, envKey) && new URL(envUrl).protocol === 'https:') {
      return {
        url: normalizarUrlSupabase(envUrl),
        key: String(envKey).trim(),
        isReal: true,
        allowMock: false,
        isProd: true,
        source: 'env',
        initError: null
      };
    }

    return {
      url: '',
      key: '',
      isReal: false,
      allowMock: false,
      isProd: true,
      source: 'none',
      initError: {
        message: 'Error de Configuración: Base de datos no configurada en producción.',
        details: 'Faltan credenciales públicas válidas (VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY). El modo local (Mock) está deshabilitado en producción.'
      }
    };
  }

  // Entorno no-producción (desarrollo Vite / pruebas automatizadas)
  if (forceMock && mockPermitido) {
    return {
      url: '',
      key: '',
      isReal: false,
      allowMock: true,
      isProd: false,
      source: 'force_mock',
      initError: null
    };
  }

  if (esCredencialSupabaseReal(customUrl, customKey)) {
    return {
      url: normalizarUrlSupabase(customUrl),
      key: String(customKey).trim(),
      isReal: true,
      allowMock: mockPermitido,
      isProd: false,
      source: 'custom',
      initError: null
    };
  }

  if (esCredencialSupabaseReal(envUrl, envKey)) {
    return {
      url: normalizarUrlSupabase(envUrl),
      key: String(envKey).trim(),
      isReal: true,
      allowMock: mockPermitido,
      isProd: false,
      source: 'env',
      initError: null
    };
  }

  if (mockPermitido) {
    return {
      url: '',
      key: '',
      isReal: false,
      allowMock: true,
      isProd: false,
      source: mockExplicitoEnv ? 'env_mock' : 'dev_mock',
      initError: null
    };
  }

  return {
    url: '',
    key: '',
    isReal: false,
    allowMock: false,
    isProd: false,
    source: 'none',
    initError: {
      message: 'Error de Configuración: No se encontraron credenciales válidas de Supabase.',
      details: 'Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY o habilita VITE_ENABLE_MOCK=true en desarrollo.'
    }
  };
}

const entornoInicial = leerEnvRuntime();
const configActiva = resolverConfiguracionEntorno(entornoInicial);

export const SUPABASE_URL = configActiva.url;
export const SUPABASE_ANON_KEY = configActiva.key;
export const isSupabaseConfigured = configActiva.isReal;

let activeClient = null;
let activeMockState = false;
let initErrorState = configActiva.initError;

if (configActiva.isReal) {
  try {
    activeClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true
      }
    });
    activeMockState = false;
    initErrorState = null;
  } catch (err) {
    if (configActiva.allowMock && !configActiva.isProd) {
      console.warn('[Supabase Config] Error al inicializar cliente en desarrollo, activando Mock Client:', err?.message || 'error');
      activeClient = createMockSupabaseClient();
      activeMockState = true;
      initErrorState = null;
    } else {
      activeClient = null;
      activeMockState = false;
      initErrorState = {
        message: 'Error de Conexión: No se pudo inicializar el cliente de base de datos.',
        details: 'La inicialización de Supabase falló en modo producción (fail-closed).'
      };
    }
  }
} else if (configActiva.allowMock) {
  activeClient = createMockSupabaseClient();
  activeMockState = true;
  initErrorState = null;
}

export const supabaseClient = activeClient;
export const isMockActive = activeMockState;
export const supabaseInitError = initErrorState;

export function esModoProduccion() {
  return Boolean(configActiva.isProd);
}

export function esModoMockPermitido() {
  return Boolean(configActiva.allowMock && !configActiva.isProd);
}

/**
 * Valida la conectividad activa con el servidor de Supabase.
 * En modo Mock permitido responde inmediatamente con éxito.
 * En modo Real verifica el endpoint Auth de Supabase (sin requerir permisos anon en tablas públicas).
 */
export async function verificarConexionSupabase(timeoutMs = 5000) {
  if (supabaseInitError || !supabaseClient) {
    return {
      ok: false,
      error: supabaseInitError || {
        message: 'Error de Configuración: Cliente de base de datos no inicializado.',
        details: 'No hay una conexión válida configurada.'
      }
    };
  }

  if (isMockActive) {
    return { ok: true, isMock: true };
  }

  try {
    if (typeof fetch === 'function' && SUPABASE_URL && SUPABASE_ANON_KEY) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = setTimeout(() => controller?.abort(), timeoutMs);
      try {
        const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
          method: 'GET',
          headers: {
            apikey: SUPABASE_ANON_KEY
          },
          signal: controller?.signal
        });
        clearTimeout(timer);

        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            error: {
              message: 'Error de Conexión: Credenciales de API de Supabase no autorizadas.',
              details: `Supabase Auth respondió con estado ${res.status}. Verifica VITE_SUPABASE_ANON_KEY.`
            }
          };
        }

        if (!res.ok) {
          return {
            ok: false,
            error: {
              message: 'Error de Conexión: No se pudo conectar con el servidor de base de datos.',
              details: `Estado HTTP ${res.status} desde Supabase Auth.`
            }
          };
        }

        return { ok: true, isMock: false };
      } catch (fetchErr) {
        clearTimeout(timer);
        throw fetchErr;
      }
    }

    const { error } = await Promise.race([
      supabaseClient.auth.getSession(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Tiempo de espera agotado al conectar con Supabase (timeout 5s)')), timeoutMs)
      )
    ]);

    if (error) {
      return {
        ok: false,
        error: {
          message: 'Error de Conexión: No se pudo conectar con el servidor de base de datos.',
          details: 'No se pudo recuperar la sesión.'
        }
      };
    }

    return { ok: true, isMock: false };
  } catch {
    return {
      ok: false,
      error: {
        message: 'Error de Conexión: No se pudo conectar con el servidor de base de datos.',
        details: 'No se pudo comprobar la conexión. Verifica la red y la configuración.'
      }
    };
  }
}

/**
 * Guarda credenciales personalizadas de Supabase en localStorage (bloqueado en producción).
 */
export async function guardarCredencialesSupabase(url, key) {
  if (esModoProduccion()) {
    throw new Error('La modificación manual de credenciales por navegador está deshabilitada en producción.');
  }

  if (!esCredencialSupabaseReal(url, key)) {
    throw new Error('La URL o la Anon Key proporcionada no es válida (no uses placeholders ni llaves secretas service_role).');
  }

  try {
    localStorage.removeItem('fundacion_force_mock');
    localStorage.setItem('fundacion_custom_supabase_url', normalizarUrlSupabase(url));
    localStorage.setItem('fundacion_custom_supabase_key', String(key).trim());
    window.location.reload();
  } catch (err) {
    console.error('Error al guardar credenciales:', err);
    throw err;
  }
}

/**
 * Activa el modo local (Mock) de persistencia inmediata (exclusivo desarrollo).
 */
export function activarModoLocalMock() {
  if (!esModoMockPermitido()) {
    throw new Error('El modo Mock está deshabilitado en producción.');
  }
  try {
    localStorage.setItem('fundacion_force_mock', 'true');
    window.location.reload();
  } catch (err) {
    console.error('Error al activar modo local:', err);
    window.location.reload();
  }
}

/**
 * Restablece cualquier credencial personalizada almacenada y recarga.
 */
export function restablecerConfiguracionDB() {
  try {
    localStorage.removeItem('fundacion_custom_supabase_url');
    localStorage.removeItem('fundacion_custom_supabase_key');
    localStorage.removeItem('fundacion_force_mock');
    window.location.reload();
  } catch (err) {
    console.error('Error al restablecer configuración:', err);
    window.location.reload();
  }
}

/**
 * Retorna el estado actual de configuración para la interfaz de usuario.
 */
export function obtenerEstadoConexionActual() {
  return {
    isMock: isMockActive,
    isProd: esModoProduccion(),
    allowMock: esModoMockPermitido(),
    url: esModoProduccion() ? '' : SUPABASE_URL,
    source: configActiva.source,
    isConfigured: isSupabaseConfigured
  };
}
