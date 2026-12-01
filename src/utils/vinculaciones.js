/**
 * Utilidad de Clasificación / Vinculación de Personas (FundaciónCRM)
 * Permite que una misma persona en `donantes` tenga una vinculación (Padrino o Beneficiario),
 * ambas simultáneamente o ninguna (Sin clasificación) sin duplicar registros.
 */
import { escaparHTML } from './formatters.js';

export const ROLES_VINCULACION = {
    PADRINO: 'Padrino',
    BENEFICIARIO: 'Beneficiario'
};

export const VINCULACIONES_VALIDAS = [
    ROLES_VINCULACION.PADRINO,
    ROLES_VINCULACION.BENEFICIARIO
];

export const OPCIONES_FILTRO_VINCULACION = [
    { value: '', label: 'Todas las vinculaciones' },
    { value: 'padrino', label: 'Padrino (incluye ambos)' },
    { value: 'beneficiario', label: 'Beneficiario (incluye ambos)' },
    { value: 'solo_padrino', label: 'Solo Padrino' },
    { value: 'solo_beneficiario', label: 'Solo Beneficiario' },
    { value: 'ambos', label: 'Padrino y Beneficiario (Ambos)' },
    { value: 'sin_clasificacion', label: 'Sin clasificación' }
];

function normalizarTextoSimple(valor) {
    return String(valor || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

/**
 * Normaliza cualquier entrada (array, texto separado por comas/y, "Ambos", null, undefined)
 * a un arreglo canónico ordenado sin duplicados: [], ['Padrino'], ['Beneficiario'] o ['Padrino', 'Beneficiario'].
 */
export function normalizarVinculaciones(valor) {
    if (valor === null || valor === undefined) return [];

    let candidatos;
    if (Array.isArray(valor)) {
        candidatos = valor;
    } else if (typeof valor === 'string') {
        const trimmed = valor.trim();
        if (!trimmed) return [];
        if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) candidatos = parsed;
                else candidatos = [trimmed];
            } catch (_e) {
                candidatos = [trimmed];
            }
        } else {
            candidatos = trimmed.split(/[,;/|]+|\s+y\s+|\s*&\s*/i);
        }
    } else {
        candidatos = [valor];
    }

    let tienePadrino = false;
    let tieneBeneficiario = false;

    for (const item of candidatos) {
        const norm = normalizarTextoSimple(item);
        if (!norm) continue;
        if (
            norm === 'sin clasificacion' ||
            norm === 'sin_clasificacion' ||
            norm === 'ninguno' ||
            norm === 'ninguna' ||
            norm === 'no aplica' ||
            norm === 'n/a'
        ) {
            continue;
        }
        if (norm === 'ambos' || norm === 'ambas' || norm === 'dual' || norm === 'padrino_beneficiario') {
            tienePadrino = true;
            tieneBeneficiario = true;
            continue;
        }
        if (norm.includes('padrin')) {
            tienePadrino = true;
        }
        if (norm.includes('beneficiari')) {
            tieneBeneficiario = true;
        }
    }

    const resultado = [];
    if (tienePadrino) resultado.push(ROLES_VINCULACION.PADRINO);
    if (tieneBeneficiario) resultado.push(ROLES_VINCULACION.BENEFICIARIO);
    return resultado;
}

/**
 * Extrae las vinculaciones normalizadas desde un objeto persona o un valor directo.
 */
export function obtenerVinculacionesPersona(personaOVinculaciones) {
    if (personaOVinculaciones && typeof personaOVinculaciones === 'object' && !Array.isArray(personaOVinculaciones)) {
        return normalizarVinculaciones(
            personaOVinculaciones.vinculaciones ??
            personaOVinculaciones.vinculacion ??
            personaOVinculaciones.roles ??
            []
        );
    }
    return normalizarVinculaciones(personaOVinculaciones);
}

/**
 * Devuelve la categoría canónica de clasificación de una persona.
 * @returns {'ambos'|'padrino'|'beneficiario'|'sin_clasificacion'}
 */
export function clasificarVinculacionPersona(personaOVinculaciones) {
    const roles = obtenerVinculacionesPersona(personaOVinculaciones);
    const esPadrino = roles.includes(ROLES_VINCULACION.PADRINO);
    const esBeneficiario = roles.includes(ROLES_VINCULACION.BENEFICIARIO);

    if (esPadrino && esBeneficiario) return 'ambos';
    if (esPadrino) return 'padrino';
    if (esBeneficiario) return 'beneficiario';
    return 'sin_clasificacion';
}

/**
 * Formatea las vinculaciones a texto legible en español.
 */
export function formatearVinculacionesTexto(personaOVinculaciones) {
    const cat = clasificarVinculacionPersona(personaOVinculaciones);
    if (cat === 'ambos') return 'Padrino y Beneficiario';
    if (cat === 'padrino') return 'Padrino';
    if (cat === 'beneficiario') return 'Beneficiario';
    return 'Sin clasificación';
}

/**
 * Evalúa si una persona coincide con un filtro de vinculación.
 */
export function coincideFiltroVinculacion(personaOVinculaciones, filtro) {
    const f = normalizarTextoSimple(filtro);
    if (!f || f === 'todos' || f === 'todas') return true;

    const roles = obtenerVinculacionesPersona(personaOVinculaciones);
    const esPadrino = roles.includes(ROLES_VINCULACION.PADRINO);
    const esBeneficiario = roles.includes(ROLES_VINCULACION.BENEFICIARIO);

    if (f === 'padrino') return esPadrino;
    if (f === 'beneficiario') return esBeneficiario;
    if (f === 'solo_padrino' || f === 'solo padrino') return esPadrino && !esBeneficiario;
    if (f === 'solo_beneficiario' || f === 'solo beneficiario') return esBeneficiario && !esPadrino;
    if (f === 'ambos' || f === 'padrino_beneficiario' || f === 'padrino y beneficiario') return esPadrino && esBeneficiario;
    if (f === 'sin_clasificacion' || f === 'sin clasificacion' || f === 'sin') return roles.length === 0;

    return true;
}

/**
 * Genera badges HTML seguros (escapados contra XSS) para tabla, ficha 360° y seguimiento.
 */
export function renderizarBadgesVinculacionHTML(personaOVinculaciones, { varianteOscura = false } = {}) {
    const roles = obtenerVinculacionesPersona(personaOVinculaciones);

    if (roles.length === 0) {
        if (varianteOscura) {
            return '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase bg-white/10 text-slate-200 border border-white/20">Sin clasificación</span>';
        }
        return '<span class="ui-badge ui-badge-neutral">Sin clasificación</span>';
    }

    const badges = roles.map(rol => {
        const seguro = escaparHTML(rol);
        if (rol === ROLES_VINCULACION.PADRINO) {
            if (varianteOscura) {
                return `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase bg-indigo-500/25 text-indigo-100 border border-indigo-300/40 inline-flex items-center gap-1"><i class="fa-solid fa-hand-holding-heart text-[9px]"></i> ${seguro}</span>`;
            }
            return `<span class="ui-badge bg-indigo-50 text-indigo-800 border border-indigo-200"><i class="fa-solid fa-hand-holding-heart text-[10px] text-indigo-600"></i> ${seguro}</span>`;
        }
        if (varianteOscura) {
            return `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase bg-teal-500/25 text-teal-100 border border-teal-300/40 inline-flex items-center gap-1"><i class="fa-solid fa-people-roof text-[9px]"></i> ${seguro}</span>`;
        }
        return `<span class="ui-badge bg-teal-50 text-teal-800 border border-teal-200"><i class="fa-solid fa-people-roof text-[10px] text-teal-600"></i> ${seguro}</span>`;
    });

    return `<div class="inline-flex flex-wrap items-center gap-1">${badges.join('')}</div>`;
}
