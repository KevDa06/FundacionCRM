/**
 * Mock Supabase Client
 * Provee persistencia local (localStorage) y emulación completa de las operaciones de Supabase
 * EXCLUSIVAMENTE para entornos de desarrollo (NODE_ENV=development) o cuando VITE_ENABLE_MOCK=true.
 * 
 * Este cliente está desacoplado y NUNCA se inicializa en producción.
 */

const memoryStorage = new Map();

function getStorageItem(key, defaultValue) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(key);
      if (stored) return JSON.parse(stored);
    }
  } catch (_e) { /* ignore */ }
  if (memoryStorage.has(key)) return memoryStorage.get(key);
  return defaultValue;
}

function setStorageItem(key, value) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  } catch (_e) { /* ignore */ }
  memoryStorage.set(key, value);
}

const HIDDEN_DEV_PROFILE = {
  id: 'dev-000',
  email: 'dev@auth.fundacion.local',
  documento: 'devsoporte',
  nombre: 'Soporte Técnico',
  rol: 'desarrollador',
  activo: true,
  created_at: '2023-01-01T00:00:00.000Z',
  updated_at: '2026-09-01T00:00:00.000Z'
};

function isHiddenDevRecord(item) {
  if (!item || typeof item !== 'object') return false;
  const rol = String(item.rol || item.usuario_rol || '').trim().toLowerCase();
  if (rol === 'desarrollador') return true;
  if (item.id === HIDDEN_DEV_PROFILE.id || item.usuario_id === HIDDEN_DEV_PROFILE.id) return true;
  return false;
}

const INITIAL_PROFILES = [
  {
    id: 'admin-000',
    email: 'coordinacion@fundacion.local',
    documento: 'admin0',
    nombre: 'Coordinación General',
    rol: 'admin',
    activo: true,
    created_at: '2024-01-01T00:00:00.000Z',
    updated_at: '2026-09-01T00:00:00.000Z'
  },
  {
    id: 'admin-001',
    email: 'admin@fundacion.local',
    documento: 'admin',
    nombre: 'Administrador General',
    rol: 'admin',
    activo: true,
    created_at: '2025-01-01T00:00:00.000Z',
    updated_at: '2026-09-01T00:00:00.000Z'
  },
  {
    id: 'operador-001',
    email: 'operador@fundacion.local',
    documento: '1234567890',
    nombre: 'Carlos Operador',
    rol: 'operador',
    activo: true,
    created_at: '2025-02-15T10:00:00.000Z',
    updated_at: '2026-09-01T00:00:00.000Z'
  },
  {
    id: 'lector-001',
    email: 'lector@fundacion.local',
    documento: 'lector',
    nombre: 'Laura Lectora',
    rol: 'lector',
    activo: true,
    created_at: '2025-03-01T10:00:00.000Z',
    updated_at: '2026-09-01T00:00:00.000Z'
  },
  HIDDEN_DEV_PROFILE
];

const _formatFechaHoy = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const _formatFechaRelativa = (offsetDias) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDias);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const INITIAL_DESTINACIONES = [
  { id: 'dest-001', nombre: 'General' },
  { id: 'dest-002', nombre: 'Apadrinamiento' },
  { id: 'dest-003', nombre: 'Fondo de Emergencia' },
  { id: 'dest-004', nombre: 'Educación y Becas' }
];

const INITIAL_DONANTES = [
  {
    id: 'donante-001',
    nombre: 'María Camila Restrepo',
    tipo: 'Natural',
    documento: '1020304050',
    correo: 'maria.restrepo@example.com',
    telefono: '3101234567',
    periodicidad: 'Mensual',
    estado: 'Activo',
    vinculaciones: ['Padrino'],
    fecha_nac: '1990-05-14',
    fecha_registro: '2025-01-10',
    nota: 'Donante comprometida con el programa de becas.',
    created_at: '2025-01-10T10:00:00.000Z',
    updated_at: '2026-09-01T10:00:00.000Z'
  },
  {
    id: 'donante-002',
    nombre: 'Inversiones y Alimentos SAS',
    tipo: 'Juridica',
    documento: '900555444-1',
    correo: 'donaciones@alimentos.com',
    telefono: '6012345678',
    periodicidad: 'Mensual',
    estado: 'Activo',
    vinculaciones: ['Padrino'],
    fecha_nac: null,
    fecha_registro: '2025-02-01',
    nota: 'Donación corporativa para el comedor comunitario.',
    created_at: '2025-02-01T12:00:00.000Z',
    updated_at: '2026-09-02T11:30:00.000Z'
  },
  {
    id: 'donante-003',
    nombre: 'Andrés Felipe Gómez',
    tipo: 'Natural',
    documento: '79888999',
    correo: 'andres.gomez@example.com',
    telefono: '3159876543',
    periodicidad: 'Ocasional',
    estado: 'Activo',
    vinculaciones: ['Padrino', 'Beneficiario'],
    fecha_nac: '1985-09-12',
    fecha_registro: '2025-03-15',
    nota: 'Aporte para eventos de fin de año y emergencias.',
    created_at: '2025-03-15T15:30:00.000Z',
    updated_at: '2026-09-03T14:15:00.000Z'
  },
  {
    id: 'donante-004',
    nombre: 'Gloria Inés Morales',
    tipo: 'Natural',
    documento: '52333444',
    correo: 'gloria.morales@example.com',
    telefono: '3004445566',
    periodicidad: 'Mensual',
    estado: 'Activo',
    vinculaciones: ['Beneficiario'],
    fecha_nac: '1978-09-08',
    fecha_registro: '2024-11-20',
    nota: 'Donante activa de larga trayectoria.',
    created_at: '2024-11-20T08:00:00.000Z',
    updated_at: '2026-09-04T09:40:00.000Z'
  },
  {
    id: 'donante-005',
    nombre: 'Pedro Antonio Salazar',
    tipo: 'Natural',
    documento: '14888222',
    correo: 'pedro.salazar@example.com',
    telefono: '3128889900',
    periodicidad: 'Anual',
    estado: 'Inactivo',
    vinculaciones: [],
    fecha_nac: '1965-03-22',
    fecha_registro: '2024-06-10',
    nota: 'Pendiente de llamada para renovación de suscripción anual.',
    created_at: '2024-06-10T14:20:00.000Z',
    updated_at: '2025-06-10T14:20:00.000Z'
  }
];

const INITIAL_RECORDATORIOS = [
  {
    id: 'rec-001',
    donante_id: 'donante-001',
    fecha_recordatorio: _formatFechaHoy(),
    estado_recordatorio: 'Pendiente',
    monto_recordatorio: 250000,
    nota_recordatorio: 'Aporte mensual programa de becas escolares',
    created_at: '2025-01-10T10:00:00.000Z',
    updated_at: '2025-01-10T10:00:00.000Z'
  },
  {
    id: 'rec-002',
    donante_id: 'donante-002',
    fecha_recordatorio: _formatFechaRelativa(5),
    estado_recordatorio: 'Pendiente',
    monto_recordatorio: 1500000,
    nota_recordatorio: 'Donación corporativa comedor comunitario',
    created_at: '2025-02-01T12:00:00.000Z',
    updated_at: '2025-02-01T12:00:00.000Z'
  },
  {
    id: 'rec-003',
    donante_id: 'donante-003',
    fecha_recordatorio: _formatFechaRelativa(-3),
    estado_recordatorio: 'Pendiente',
    monto_recordatorio: 100000,
    nota_recordatorio: 'Aporte para campaña de útiles y emergencias',
    created_at: '2025-03-15T15:30:00.000Z',
    updated_at: '2025-03-15T15:30:00.000Z'
  },
  {
    id: 'rec-004',
    donante_id: 'donante-004',
    fecha_recordatorio: _formatFechaRelativa(12),
    estado_recordatorio: 'Mensaje enviado',
    monto_recordatorio: 180000,
    nota_recordatorio: 'Confirmó fecha de transferencia fin de mes',
    created_at: '2024-11-20T08:00:00.000Z',
    updated_at: '2024-11-20T08:00:00.000Z'
  },
  {
    id: 'rec-005',
    donante_id: 'donante-004',
    fecha_recordatorio: _formatFechaRelativa(2),
    estado_recordatorio: 'Pendiente',
    monto_recordatorio: 180000,
    nota_recordatorio: 'Aporte periódico apadrinamiento educativo',
    created_at: '2024-11-20T08:00:00.000Z',
    updated_at: '2024-11-20T08:00:00.000Z'
  }
];

const INITIAL_DONACIONES = [
  {
    id: 'don-001',
    donante_id: 'donante-001',
    monto: 250000,
    moneda_aporte: 'COP',
    fecha: '2026-09-01',
    medio: 'Transferencia',
    comprobante: 'TRF-9021',
    destinacion: 'Apadrinamiento',
    nota: 'Aporte mensual de educación',
    created_at: '2026-09-01T10:00:00.000Z'
  },
  {
    id: 'don-002',
    donante_id: 'donante-002',
    monto: 1500000,
    moneda_aporte: 'COP',
    fecha: '2026-09-02',
    medio: 'Transferencia',
    comprobante: 'TRF-9034',
    destinacion: 'Donación General',
    nota: 'Alimentación septiembre',
    created_at: '2026-09-02T11:30:00.000Z'
  },
  {
    id: 'don-003',
    donante_id: 'donante-003',
    monto: 100,
    moneda_aporte: 'USD',
    fecha: '2026-09-03',
    medio: 'Tarjeta',
    comprobante: 'CC-8821',
    destinacion: 'Fondo de Emergencia',
    nota: 'Donación internacional online',
    created_at: '2026-09-03T14:15:00.000Z'
  },
  {
    id: 'don-004',
    donante_id: 'donante-004',
    monto: 180000,
    moneda_aporte: 'COP',
    fecha: '2026-09-04',
    medio: 'PSE',
    comprobante: 'PSE-4401',
    destinacion: 'Apadrinamiento',
    nota: 'Aporte mensual apadrinamiento',
    created_at: '2026-09-04T09:40:00.000Z'
  },
  {
    id: 'don-005',
    donante_id: 'donante-001',
    monto: 250000,
    moneda_aporte: 'COP',
    fecha: '2026-08-01',
    medio: 'Transferencia',
    comprobante: 'TRF-8109',
    destinacion: 'Apadrinamiento',
    nota: 'Aporte mensual agosto',
    created_at: '2026-08-01T10:00:00.000Z'
  },
  {
    id: 'don-006',
    donante_id: 'donante-004',
    monto: 180000,
    moneda_aporte: 'COP',
    fecha: '2026-08-05',
    medio: 'PSE',
    comprobante: 'PSE-3920',
    destinacion: 'Apadrinamiento',
    nota: 'Aporte mensual agosto',
    created_at: '2026-08-05T09:40:00.000Z'
  }
];

const INITIAL_AUDITORIA = [
  {
    id: 'audit-001',
    tabla: 'donaciones',
    operacion: 'INSERT',
    registro_id: 'don-004',
    usuario_id: 'admin-001',
    usuario_nombre: 'Administrador General',
    usuario_documento: 'admin',
    usuario_email: 'admin@fundacion.local',
    datos_anteriores: null,
    datos_nuevos: { monto: 180000, moneda_aporte: 'COP', donante_id: 'donante-004' },
    fecha: '2026-09-04T09:40:00.000Z',
    created_at: '2026-09-04T09:40:00.000Z'
  },
  {
    id: 'audit-002',
    tabla: 'donantes',
    operacion: 'INSERT',
    registro_id: 'donante-001',
    usuario_id: 'admin-001',
    usuario_nombre: 'Administrador General',
    usuario_documento: 'admin',
    usuario_email: 'admin@fundacion.local',
    datos_anteriores: null,
    datos_nuevos: { nombre: 'María Camila Restrepo', documento: '1020304050' },
    fecha: '2025-01-10T10:00:00.000Z',
    created_at: '2025-01-10T10:00:00.000Z'
  }
];

function getTableData(tableName) {
  const defaults = {
    profiles: INITIAL_PROFILES,
    donantes: INITIAL_DONANTES,
    donaciones: INITIAL_DONACIONES,
    auditoria_operaciones: INITIAL_AUDITORIA,
    recordatorios_donacion: INITIAL_RECORDATORIOS,
    destinaciones: INITIAL_DESTINACIONES
  };
  const data = getStorageItem(`fundacion_db_${tableName}`, defaults[tableName] || []);
  if (tableName === 'profiles' && Array.isArray(data)) {
    const idx = data.findIndex(p => p.id === HIDDEN_DEV_PROFILE.id || String(p.rol || '').toLowerCase() === 'desarrollador');
    if (idx === -1) {
      return [...data, HIDDEN_DEV_PROFILE];
    }
    if (data[idx].rol !== 'desarrollador') {
      const copy = [...data];
      copy[idx] = { ...copy[idx], rol: 'desarrollador', activo: true };
      return copy;
    }
  }
  return data;
}

function setTableData(tableName, data) {
  setStorageItem(`fundacion_db_${tableName}`, data);
}

export function seedMockTable(tableName, data) {
  setTableData(tableName, Array.isArray(data) ? data : []);
}

export function resetMockStorage() {
  memoryStorage.clear();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      for (const tbl of ['profiles', 'donantes', 'donaciones', 'auditoria_operaciones', 'recordatorios_donacion', 'destinaciones']) {
        window.localStorage.removeItem(`fundacion_db_${tbl}`);
      }
    }
  } catch (_e) { /* ignore */ }
}

function normalizeTextMock(val = '') {
  return String(val ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function getNestedField(item, column) {
  if (!item || !column) return undefined;
  if (!String(column).includes('.')) return item[column];
  const parts = String(column).split('.');
  let cur = item;
  for (const p of parts) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[p];
  }
  return cur;
}

function matchIlike(rawVal, pattern) {
  const val = String(rawVal ?? '');
  const escaped = String(pattern ?? '')
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/%/g, '.*')
    .replace(/_/g, '.');
  const rx = new RegExp(`^${escaped}$`, 'is');
  return rx.test(val);
}

function splitTopLevelCommas(expr) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function matchFilterCondition(item, cond) {
  const { type, column, value, pattern, values, op, expr } = cond;
  if (type === 'or') {
    const clauses = splitTopLevelCommas(String(expr || ''));
    return clauses.some((cl) => {
      const m = cl.match(/^([a-zA-Z0-9_.]+)\.(ilike|eq|neq|is|gte|lte|gt|lt)\.([\s\S]*)$/);
      if (!m) return false;
      const [, col, oper, rawArg] = m;
      const arg = rawArg === 'null' ? null : rawArg;
      if (oper === 'ilike') return matchFilterCondition(item, { type: 'ilike', column: col, pattern: arg });
      if (oper === 'eq') return matchFilterCondition(item, { type: 'eq', column: col, value: arg });
      if (oper === 'neq') return matchFilterCondition(item, { type: 'neq', column: col, value: arg });
      if (oper === 'is') return matchFilterCondition(item, { type: 'is', column: col, value: arg });
      if (oper === 'gte') return matchFilterCondition(item, { type: 'gte', column: col, value: arg });
      if (oper === 'lte') return matchFilterCondition(item, { type: 'lte', column: col, value: arg });
      if (oper === 'gt') return matchFilterCondition(item, { type: 'gt', column: col, value: arg });
      if (oper === 'lt') return matchFilterCondition(item, { type: 'lt', column: col, value: arg });
      return false;
    });
  }

  const raw = getNestedField(item, column);
  if (type === 'eq') {
    if (Array.isArray(raw) && typeof value === 'string' && value.startsWith('{') && value.endsWith('}')) {
      const inner = value.slice(1, -1).trim();
      const targetArr = inner === '' ? [] : inner.split(',').map((s) => s.trim());
      return JSON.stringify(raw) === JSON.stringify(targetArr);
    }
    return String(raw) === String(value);
  }
  if (type === 'neq') return String(raw) !== String(value);
  if (type === 'is') return value === null ? (raw === null || raw === undefined) : raw === value;
  if (type === 'not') {
    if (op === 'is') return !matchFilterCondition(item, { type: 'is', column, value });
    if (op === 'eq') return !matchFilterCondition(item, { type: 'eq', column, value });
    if (op === 'ilike') return !matchFilterCondition(item, { type: 'ilike', column, pattern: value });
    return true;
  }
  if (type === 'ilike') return matchIlike(raw, pattern);
  if (type === 'in') {
    const setVals = new Set(values.map((v) => String(v)));
    return setVals.has(String(raw));
  }
  if (type === 'contains') {
    const arr = Array.isArray(raw) ? raw : [];
    const targets = Array.isArray(value) ? value : [value];
    return targets.every((t) => arr.includes(t));
  }
  if (type === 'gte') return raw !== null && raw !== undefined && String(raw) >= String(value);
  if (type === 'lte') return raw !== null && raw !== undefined && String(raw) <= String(value);
  if (type === 'gt') return raw !== null && raw !== undefined && String(raw) > String(value);
  if (type === 'lt') return raw !== null && raw !== undefined && String(raw) < String(value);
  return true;
}

class MockQueryBuilder {
  constructor(tableName, action = 'select', payload = null, selectCols = '*', selectOptions = {}) {
    this.tableName = tableName;
    this.action = action;
    this.payload = payload;
    this.selectCols = selectCols;
    this.countMode = selectOptions?.count || null;
    this.headOnly = Boolean(selectOptions?.head);
    this.filters = [];
    this.orderClauses = [];
    this.limitCount = null;
    this.rangeClause = null;
    this.isSingle = false;
    this.returning = false;
  }

  eq(column, value) {
    this.filters.push({ type: 'eq', column, value });
    return this;
  }

  neq(column, value) {
    this.filters.push({ type: 'neq', column, value });
    return this;
  }

  is(column, value) {
    this.filters.push({ type: 'is', column, value });
    return this;
  }

  not(column, op, value) {
    this.filters.push({ type: 'not', column, op, value });
    return this;
  }

  gte(column, value) {
    this.filters.push({ type: 'gte', column, value });
    return this;
  }

  lte(column, value) {
    this.filters.push({ type: 'lte', column, value });
    return this;
  }

  gt(column, value) {
    this.filters.push({ type: 'gt', column, value });
    return this;
  }

  lt(column, value) {
    this.filters.push({ type: 'lt', column, value });
    return this;
  }

  ilike(column, pattern) {
    this.filters.push({ type: 'ilike', column, pattern });
    return this;
  }

  in(column, values) {
    this.filters.push({ type: 'in', column, values: Array.isArray(values) ? values : [] });
    return this;
  }

  contains(column, value) {
    this.filters.push({ type: 'contains', column, value });
    return this;
  }

  or(expr) {
    this.filters.push({ type: 'or', expr });
    return this;
  }

  order(column, options = {}) {
    this.orderClauses.push({ column, ascending: options.ascending !== false });
    return this;
  }

  select(cols = '*', options = {}) {
    this.selectCols = cols;
    this.returning = true;
    if (options && typeof options === 'object') {
      if (options.count !== undefined) this.countMode = options.count;
      if (options.head !== undefined) this.headOnly = Boolean(options.head);
    }
    return this;
  }

  limit(count) {
    this.limitCount = count;
    return this;
  }

  range(desde, hasta) {
    this.rangeClause = { desde, hasta };
    return this;
  }

  maybeSingle() {
    this.isSingle = true;
    return this;
  }

  single() {
    this.isSingle = true;
    return this;
  }

  async _execute() {
    const list = [...getTableData(this.tableName)];

    if (this.action === 'select') {
      const queryById = this.filters.some(f => f.type === 'eq' && f.column === 'id');
      let workingList = list;

      if (this.tableName === 'donaciones' && String(this.selectCols || '').includes('donantes')) {
        const donantesList = getTableData('donantes');
        const donantesMap = new Map(donantesList.map((d) => [String(d.id), d]));
        workingList = list.map((item) => {
          const d = donantesMap.get(String(item.donante_id));
          return {
            ...item,
            donantes: d ? {
              id: d.id,
              nombre: d.nombre,
              documento: d.documento,
              vinculaciones: Array.isArray(d.vinculaciones) ? d.vinculaciones : []
            } : null
          };
        });
      }

      let result = workingList.filter(item => {
        if (this.tableName === 'profiles' && !queryById && isHiddenDevRecord(item)) {
          return false;
        }
        if (this.tableName === 'auditoria_operaciones' && isHiddenDevRecord(item)) {
          return false;
        }
        for (const f of this.filters) {
          if (!matchFilterCondition(item, f)) return false;
        }
        return true;
      });

      if (this.orderClauses.length > 0) {
        result.sort((a, b) => {
          for (const { column, ascending } of this.orderClauses) {
            const valA = getNestedField(a, column) ?? '';
            const valB = getNestedField(b, column) ?? '';
            if (valA < valB) return ascending ? -1 : 1;
            if (valA > valB) return ascending ? 1 : -1;
          }
          return 0;
        });
      }

      const totalMatchedCount = result.length;

      if (this.rangeClause !== null) {
        const { desde, hasta } = this.rangeClause;
        if (Number.isInteger(desde) && Number.isInteger(hasta) && desde >= 0 && hasta >= desde) {
          result = result.slice(desde, hasta + 1);
        }
      } else if (this.limitCount !== null) {
        result = result.slice(0, this.limitCount);
      }

      if (this.tableName === 'recordatorios_donacion') {
        const donantesList = getTableData('donantes');
        const donantesMap = new Map(donantesList.map(d => [d.id, d]));
        result = result.map(item => {
          const donante = donantesMap.get(item.donante_id);
          return {
            ...item,
            donantes: donante ? {
              nombre: donante.nombre,
              documento: donante.documento,
              telefono: donante.telefono,
              correo: donante.correo
            } : null
          };
        });
      }

      if (this.isSingle) {
        return {
          data: result[0] || null,
          count: this.countMode === 'exact' ? totalMatchedCount : null,
          error: null
        };
      }
      return {
        data: this.headOnly ? null : result,
        count: this.countMode === 'exact' ? totalMatchedCount : null,
        error: null
      };
    }

    if (this.action === 'insert') {
      const itemsToInsert = Array.isArray(this.payload) ? this.payload : [this.payload];
      if (this.tableName === 'donantes') {
        const docsExistentes = new Set(
          list
            .filter(d => d && d.documento && String(d.documento).trim() !== '')
            .map(d => String(d.documento).trim().toLowerCase())
        );
        for (const item of itemsToInsert) {
          const doc = item?.documento ? String(item.documento).trim().toLowerCase() : '';
          if (doc && docsExistentes.has(doc)) {
            return {
              data: null,
              error: { code: '23505', message: `duplicate key value violates unique constraint (documento=${doc})` }
            };
          }
          if (doc) docsExistentes.add(doc);
        }
      }

      const created = itemsToInsert.map(item => {
        const base = {
          id: item.id || `${this.tableName}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          created_at: item.created_at || new Date().toISOString(),
          updated_at: item.updated_at || new Date().toISOString(),
          ...item
        };
        if (this.tableName === 'donantes' && !Array.isArray(base.vinculaciones)) {
          base.vinculaciones = [];
        }
        return base;
      });

      const updatedList = [...list, ...created];
      setTableData(this.tableName, updatedList);

      return {
        data: Array.isArray(this.payload) ? created : created[0],
        error: null
      };
    }

    if (this.action === 'update') {
      const actualizados = [];
      const updatedList = list.map(item => {
        if (!this.filters.every(f => matchFilterCondition(item, f))) return item;
        const actualizado = { ...item, ...this.payload, updated_at: new Date().toISOString() };
        actualizados.push(actualizado);
        return actualizado;
      });

      setTableData(this.tableName, updatedList);
      if (this.returning && this.isSingle && actualizados.length !== 1) {
        return { data: null, error: { code: 'PGRST116' } };
      }
      return { data: this.returning ? (this.isSingle ? actualizados[0] : actualizados) : this.payload, error: null };
    }

    if (this.action === 'delete') {
      const remaining = list.filter(item => {
        const matches = this.filters.every(f => matchFilterCondition(item, f));
        return !matches;
      });

      const removed = list.filter(item => !remaining.includes(item));
      if (this.isSingle && removed.length !== 1) return { data: null, error: { code: 'PGRST116' } };
      if (this.tableName === 'donantes') {
        const ids = new Set(removed.map(item => item.id));
        for (const table of ['donaciones', 'recordatorios_donacion']) {
          setTableData(table, getTableData(table).filter(item => !ids.has(item.donante_id)));
        }
      }
      setTableData(this.tableName, remaining);
      return { data: this.isSingle ? { id: removed[0].id } : null, error: null };
    }

    return { data: null, error: null };
  }

  then(onFulfilled, onRejected) {
    return this._execute().then(onFulfilled, onRejected);
  }
}

const authListeners = new Set();

function notifyAuth(event, session) {
  authListeners.forEach(cb => {
    try { cb(event, session); } catch (e) { console.error('Error in auth listener:', e); }
  });
}

function esDonanteIncompletoMock(d) {
  if (!d) return true;
  const docVacio = !d.documento || String(d.documento).trim() === '';
  const telVacio = !d.telefono || String(d.telefono).trim() === '';
  const correoVacio = !d.correo || String(d.correo).trim() === '';
  const nombreVacio = !d.nombre || String(d.nombre).trim() === '' || d.nombre === 'Sin nombre registrado';
  const tipoVacio = !d.tipo || String(d.tipo).trim() === '';
  const periVacia = !d.periodicidad || String(d.periodicidad).trim() === '';
  return docVacio || telVacio || correoVacio || nombreVacio || tipoVacio || periVacia;
}

function coincideVincMock(vincRaw, filtro) {
  if (!filtro) return true;
  const v = Array.isArray(vincRaw) ? vincRaw : [];
  if (filtro === 'padrino') return v.includes('Padrino');
  if (filtro === 'beneficiario') return v.includes('Beneficiario');
  if (filtro === 'solo_padrino') return v.includes('Padrino') && v.length === 1;
  if (filtro === 'solo_beneficiario') return v.includes('Beneficiario') && v.length === 1;
  if (filtro === 'ambos') return v.includes('Padrino') && v.includes('Beneficiario');
  if (filtro === 'sin_clasificacion') return v.length === 0;
  return true;
}

export function createMockSupabaseClient() {
  return {
    from(tableName) {
      return {
        select(cols = '*', options = {}) {
          return new MockQueryBuilder(tableName, 'select', null, cols, options);
        },
        insert(payload) {
          return new MockQueryBuilder(tableName, 'insert', payload);
        },
        update(payload) {
          return new MockQueryBuilder(tableName, 'update', payload);
        },
        delete() {
          return new MockQueryBuilder(tableName, 'delete');
        }
      };
    },

    auth: {
      onAuthStateChange(callback) {
        authListeners.add(callback);
        return {
          data: {
            subscription: {
              unsubscribe: () => authListeners.delete(callback)
            }
          }
        };
      },

      async getSession() {
        const session = getStorageItem('fundacion_mock_session', null);
        return { data: { session }, error: null };
      },

      async signInWithPassword({ email, password: _password }) {
        const profiles = getTableData('profiles');
        const cleanEmail = String(email || '').trim().toLowerCase();

        const profile = profiles.find(p => {
          const pEmail = String(p.email || '').trim().toLowerCase();
          const pDoc = String(p.documento || '').trim().toLowerCase();
          return pEmail === cleanEmail || (pDoc && cleanEmail === `${pDoc}@auth.fundacion.local`);
        });

        if (!profile) {
          return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
        }

        if (profile.activo === false) {
          return { data: { user: null, session: null }, error: { message: 'Cuenta inactiva' } };
        }

        const session = {
          access_token: `mock-token-${profile.id}-${Date.now()}`,
          token_type: 'bearer',
          user: {
            id: profile.id,
            email: profile.email,
            user_metadata: {
              nombre: profile.nombre,
              documento: profile.documento
            }
          }
        };

        setStorageItem('fundacion_mock_session', session);
        notifyAuth('SIGNED_IN', session);
        return { data: { user: session.user, session }, error: null };
      },

      async signOut() {
        setStorageItem('fundacion_mock_session', null);
        notifyAuth('SIGNED_OUT', null);
        return { error: null };
      }
    },

    async rpc(fnName, args = {}) {
      if (fnName === 'obtener_login_info') {
        const pDoc = String(args.p_documento || '').trim().toLowerCase();
        const profiles = getTableData('profiles');
        const profile = profiles.find(p => {
          const doc = String(p.documento || '').trim().toLowerCase();
          const em = String(p.email || '').trim().toLowerCase();
          return doc === pDoc || em === pDoc || (doc && `${doc}@auth.fundacion.local` === pDoc);
        });

        if (profile) {
          return { data: { encontrado: true, activo: profile.activo, email: profile.email }, error: null };
        }
        return { data: { encontrado: false }, error: null };
      }

      if (fnName === 'importar_donaciones_batch') {
        const items = args.donaciones_json || [];
        const current = getTableData('donaciones');
        const toAdd = items.map((it, idx) => ({
          id: it.id || `don-imp-${Date.now()}-${idx}`,
          created_at: new Date().toISOString(),
          ...it
        }));
        setTableData('donaciones', [...current, ...toAdd]);
        return { data: { insertadas: toAdd.length }, error: null };
      }

      if (fnName === 'admin_cambiar_password') {
        return { data: { success: true }, error: null };
      }

      if (fnName === 'buscar_donantes_paginados') {
        const list = [...getTableData('donantes')];
        const term = normalizeTextMock(args.p_termino || '');
        const vinc = String(args.p_vinculacion || '').trim();
        const tipo = String(args.p_tipo || '').trim();
        const peri = String(args.p_periodicidad || '').trim();
        const estado = String(args.p_estado || '').trim();
        const orden = String(args.p_orden || 'nombre_asc').trim();
        const desde = Math.max(0, parseInt(args.p_desde ?? 0, 10) || 0);
        const hasta = Math.max(desde, parseInt(args.p_hasta ?? 24, 10) || 24);
        const kwIncomp = term.includes('incomplet') || term.includes('sin') || term.includes('falt');

        const filtrados = list.filter((d) => {
          if (!d) return false;
          const incomp = esDonanteIncompletoMock(d);
          if (term) {
            const vTxt = normalizeTextMock((d.vinculaciones || []).join(' '));
            const matchTxt = normalizeTextMock(d.nombre).includes(term)
              || normalizeTextMock(d.documento).includes(term)
              || normalizeTextMock(d.telefono).includes(term)
              || normalizeTextMock(d.correo).includes(term)
              || normalizeTextMock(d.nota).includes(term)
              || vTxt.includes(term)
              || (kwIncomp && incomp);
            if (!matchTxt) return false;
          }
          if (estado === 'incompletos' && !incomp) return false;
          if (estado && estado !== 'incompletos' && d.estado !== estado) return false;
          if (tipo && d.tipo !== tipo) return false;
          if (peri && d.periodicidad !== peri) return false;
          if (!coincideVincMock(d.vinculaciones, vinc)) return false;
          return true;
        });

        filtrados.sort((a, b) => {
          if (orden === 'nombre_desc') {
            const cmp = String(b.nombre || '').localeCompare(String(a.nombre || ''), 'es', { sensitivity: 'base' });
            if (cmp !== 0) return cmp;
          } else if (orden === 'creacion_desc') {
            const diff = String(b.created_at || b.fecha_registro || '').localeCompare(String(a.created_at || a.fecha_registro || ''));
            if (diff !== 0) return diff;
          } else if (orden === 'creacion_asc') {
            const diff = String(a.created_at || a.fecha_registro || '').localeCompare(String(b.created_at || b.fecha_registro || ''));
            if (diff !== 0) return diff;
          } else if (orden === 'actualizacion_desc') {
            const diff = String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || ''));
            if (diff !== 0) return diff;
          } else {
            const cmp = String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es', { sensitivity: 'base' });
            if (cmp !== 0) return cmp;
          }
          return String(a.id || '').localeCompare(String(b.id || ''));
        });

        const totalCount = filtrados.length;
        const pageRows = filtrados.slice(desde, hasta + 1).map((r) => ({ ...r, total_count: totalCount }));
        return { data: pageRows, error: null };
      }

      if (fnName === 'buscar_donaciones_paginadas') {
        const donantesList = getTableData('donantes');
        const mapDon = new Map(donantesList.map((d) => [String(d.id), d]));
        const list = [...getTableData('donaciones')];
        const term = normalizeTextMock(args.p_termino || '');
        const dest = String(args.p_destinacion || '').trim();
        const vinc = String(args.p_vinculacion || '').trim();
        const medio = normalizeTextMock(args.p_medio || '');
        const moneda = String(args.p_moneda || '').trim().toUpperCase();
        const mes = String(args.p_mes || '').trim();
        const fDesde = args.p_fecha_desde ? String(args.p_fecha_desde).slice(0, 10) : '';
        const fHasta = args.p_fecha_hasta ? String(args.p_fecha_hasta).slice(0, 10) : '';
        const orden = String(args.p_orden || 'fecha_desc').trim();
        const tasaUsd = Number(args.p_tasa_usd) || 4000;
        const tasaEur = Number(args.p_tasa_eur) || 4400;
        const desde = Math.max(0, parseInt(args.p_desde ?? 0, 10) || 0);
        const hasta = Math.max(desde, parseInt(args.p_hasta ?? 24, 10) || 24);
        const kwIncomp = term.includes('incomplet') || term.includes('sin') || term.includes('falt');

        const normCOP = (dn) => {
          const mon = String(dn.moneda_aporte || 'COP').toUpperCase();
          const m = Number(dn.monto) || 0;
          if (mon === 'USD') return m * tasaUsd;
          if (mon === 'EUR') return m * tasaEur;
          return m;
        };

        const esIncomp = (dn, don) => {
          const fechaVacia = !dn.fecha || String(dn.fecha).trim() === '' || dn.fecha === 'Sin fecha';
          const donIncomp = !don || !dn.donante_id || !don.nombre || don.nombre.toLowerCase().includes('sin vincular') || don.nombre.toLowerCase().includes('sin registrar') || !don.documento;
          const montoIncomp = !dn.monto || Number(dn.monto) <= 0;
          const medIncomp = !dn.medio || String(dn.medio).trim() === '' || dn.medio === 'No especificado';
          const dstIncomp = !dn.destinacion || String(dn.destinacion).trim() === '' || dn.destinacion === 'No especificada';
          const cmpIncomp = !dn.comprobante || String(dn.comprobante).trim() === '' || dn.comprobante === 'S/N' || dn.comprobante === 'N/A';
          return fechaVacia || donIncomp || montoIncomp || medIncomp || dstIncomp || cmpIncomp;
        };

        const filtrados = list.filter((dn) => {
          if (!dn) return false;
          const don = dn.donante_id !== null && dn.donante_id !== undefined ? (mapDon.get(String(dn.donante_id)) || null) : null;
          const incomp = esIncomp(dn, don);
          if (term) {
            const matchTxt = normalizeTextMock(dn.comprobante).includes(term)
              || normalizeTextMock(don?.nombre).includes(term)
              || normalizeTextMock(don?.documento).includes(term)
              || normalizeTextMock(dn.destinacion).includes(term)
              || normalizeTextMock(dn.medio).includes(term)
              || normalizeTextMock(dn.nota).includes(term)
              || String(dn.monto ?? '').toLowerCase().includes(term)
              || normalizeTextMock(dn.moneda_aporte || 'COP').includes(term)
              || normalizeTextMock((don?.vinculaciones || []).join(' ')).includes(term)
              || (kwIncomp && incomp);
            if (!matchTxt) return false;
          }
          const fIso = String(dn.fecha || '').slice(0, 10);
          if (mes && !String(dn.fecha || '').startsWith(mes)) return false;
          if (fDesde && (!fIso || fIso < fDesde)) return false;
          if (fHasta && (!fIso || fIso > fHasta)) return false;
          if (dest === 'incompletas' && !incomp) return false;
          if (dest && dest !== 'incompletas' && dn.destinacion !== dest) return false;
          if (medio && normalizeTextMock(dn.medio) !== medio) return false;
          if (moneda && String(dn.moneda_aporte || 'COP').toUpperCase() !== moneda) return false;
          if (vinc && (!don || !coincideVincMock(don.vinculaciones, vinc))) return false;
          return true;
        });

        filtrados.sort((a, b) => {
          const donA = mapDon.get(String(a.donante_id));
          const donB = mapDon.get(String(b.donante_id));
          if (orden === 'fecha_asc') {
            const cmp = String(a.fecha || '').localeCompare(String(b.fecha || ''));
            if (cmp !== 0) return cmp;
          } else if (orden === 'monto_desc' || orden === 'monto_asc') {
            const diff = orden === 'monto_desc' ? normCOP(b) - normCOP(a) : normCOP(a) - normCOP(b);
            if (diff !== 0) return diff;
          } else if (orden === 'donante_asc' || orden === 'donante_desc') {
            const nA = String(donA?.nombre || 'ZZZ Sin vincular');
            const nB = String(donB?.nombre || 'ZZZ Sin vincular');
            const cmp = nA.localeCompare(nB, 'es', { sensitivity: 'base' });
            if (cmp !== 0) return orden === 'donante_asc' ? cmp : -cmp;
          } else {
            const cmp = String(b.fecha || '').localeCompare(String(a.fecha || ''));
            if (cmp !== 0) return cmp;
          }
          const cmpFechaTie = String(b.fecha || '').localeCompare(String(a.fecha || ''));
          if (cmpFechaTie !== 0) return cmpFechaTie;
          const cmpCreated = String(b.created_at || '').localeCompare(String(a.created_at || ''));
          if (cmpCreated !== 0) return cmpCreated;
          return String(a.id || '').localeCompare(String(b.id || ''));
        });

        const totalCount = filtrados.length;
        const pageRows = filtrados.slice(desde, hasta + 1).map((dn) => {
          const don = mapDon.get(String(dn.donante_id));
          return {
            ...dn,
            donante_nombre: don?.nombre || null,
            donante_documento: don?.documento || null,
            donante_vinculaciones: Array.isArray(don?.vinculaciones) ? don.vinculaciones : [],
            total_count: totalCount
          };
        });
        return { data: pageRows, error: null };
      }

      if (fnName === 'obtener_resumen_dashboard_crm') {
        const anio = parseInt(args.p_anio ?? new Date().getFullYear(), 10);
        const mes = parseInt(args.p_mes ?? (new Date().getMonth() + 1), 10);
        const tasaUsd = Number(args.p_tasa_usd) || 4000;
        const tasaEur = Number(args.p_tasa_eur) || 4400;
        const donaciones = getTableData('donaciones');
        const donantes = getTableData('donantes');
        let totalCop = 0;
        let mesCop = 0;
        for (const d of donaciones) {
          const mon = String(d.moneda_aporte || 'COP').toUpperCase();
          const m = Number(d.monto) || 0;
          const cop = mon === 'USD' ? m * tasaUsd : (mon === 'EUR' ? m * tasaEur : m);
          totalCop += cop;
          const parts = String(d.fecha || '').split('-');
          if (parseInt(parts[0], 10) === anio && parseInt(parts[1], 10) === mes) {
            mesCop += cop;
          }
        }
        return {
          data: {
            total_cop: totalCop,
            mes_cop: mesCop,
            total_donaciones: donaciones.length,
            total_donantes: donantes.length,
            donantes_activos: donantes.filter((d) => d && d.estado === 'Activo').length
          },
          error: null
        };
      }

      return { data: null, error: null };
    },

    functions: {
      async invoke(fnName, { body = {} } = {}) {
        if (fnName === 'gestion-usuarios') {
          if (body.accion === 'crear') {
            const cleanDoc = String(body.documento || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
            const cleanRol = String(body.rol || 'operador').trim().toLowerCase();
            const cleanEmail = body.email ? String(body.email).trim().toLowerCase() : `${cleanDoc}@auth.fundacion.local`;
            if (cleanDoc.length < 3 || !['admin', 'operador', 'lector'].includes(cleanRol)) {
              return { data: { error: 'No permitido' }, error: { message: 'No permitido' } };
            }
            const profiles = getTableData('profiles');
            if (profiles.some(p => String(p.documento || '').toLowerCase() === cleanDoc || String(p.email || '').toLowerCase() === cleanEmail)) {
              return { data: { error: 'Usuario duplicado' }, error: { message: 'Ya existe un usuario con ese documento o correo.' } };
            }
            const newProf = {
              id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              email: cleanEmail,
              documento: cleanDoc,
              nombre: body.nombre,
              rol: cleanRol,
              activo: true,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString()
            };
            setTableData('profiles', [newProf, ...profiles]);
            return { data: { success: true, user: newProf }, error: null };
          }
          if (body.accion === 'cambiar_rol') {
            const cleanRol = String(body.nuevoRol || '').trim().toLowerCase();
            if (!['admin', 'operador', 'lector'].includes(cleanRol)) {
              return { data: { error: 'Rol no válido' }, error: { message: 'Rol no válido' } };
            }
            const profiles = getTableData('profiles');
            const target = profiles.find(p => p.id === body.userId);
            if (!target || isHiddenDevRecord(target)) {
              return { data: { error: 'Usuario no permitido' }, error: { message: 'Usuario no permitido' } };
            }
            setTableData('profiles', profiles.map(p => p.id === body.userId ? { ...p, rol: cleanRol, updated_at: new Date().toISOString() } : p));
            return { data: { success: true, userId: body.userId, nuevoRol: cleanRol }, error: null };
          }
          if (body.accion === 'cambiar_estado') {
            const profiles = getTableData('profiles');
            const target = profiles.find(p => p.id === body.userId);
            if (!target || isHiddenDevRecord(target)) {
              return { data: { error: 'Usuario no permitido' }, error: { message: 'Usuario no permitido' } };
            }
            setTableData('profiles', profiles.map(p => p.id === body.userId ? { ...p, activo: Boolean(body.activo), updated_at: new Date().toISOString() } : p));
            return { data: { success: true, userId: body.userId, activo: Boolean(body.activo) }, error: null };
          }
        }
        return { data: { success: true }, error: null };
      }
    }
  };
}
