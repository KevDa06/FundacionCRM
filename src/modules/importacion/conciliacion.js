// Los UUID se derivan de los datos normalizados. No se guarda el archivo en el navegador.
export async function idImportacion(ambito, valores) {
    const bytes = new TextEncoder().encode(JSON.stringify([ambito, valores]));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).slice(0, 16);
    digest[6] = (digest[6] & 15) | 128;
    digest[8] = (digest[8] & 63) | 128;
    const hex = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function camposIdentidadDonacion(d) {
    return [d.donante_id, d.fecha, Number(d.monto), d.moneda_aporte, d.medio || '', d.comprobante || 'S/N', d.destinacion || ''];
}

export async function consultarIds(cliente, tabla, ids) {
    const encontrados = new Set();
    for (let offset = 0; offset < ids.length; offset += 80) {
        const { data, error } = await cliente.from(tabla).select('id').in('id', ids.slice(offset, offset + 80));
        if (error) throw error;
        for (const fila of data) encontrados.add(fila.id);
    }
    return encontrados;
}

export async function guardarDonacionesImportadas(cliente, filas, lote, verificarSesion = () => {}) {
    const vistos = new Set();
    const procesadas = new Set(lote.coincidenciasVistas);
    const preparadas = [];
    for (const { fila, payload } of filas) {
        const id = await idImportacion('donacion-v2', [lote.origen, fila]);
        const anterior = await idImportacion('donacion-v1', camposIdentidadDonacion(payload));
        preparadas.push({ datos: { ...payload, id }, anterior: procesadas.has(anterior) ? null : anterior });
        vistos.add(anterior);
        procesadas.add(anterior);
    }
    verificarSesion();
    const coincidencias = await consultarIds(cliente, 'donaciones', [...vistos]);
    if (coincidencias.size && !['reanudar', 'nuevo'].includes(lote.modoAnterior)) {
        const error = new Error('Selecciona cómo tratar las coincidencias de importaciones anteriores.');
        error.code = 'IMPORTACION_ANTERIOR';
        throw error;
    }
    const datos = preparadas.map(({ datos, anterior }) =>
        lote.modoAnterior === 'reanudar' && coincidencias.has(anterior) ? { ...datos, id: anterior } : datos);
    const resultado = await guardarFilasImportadas(cliente, 'donaciones', datos, verificarSesion, lote.insertarFilas);
    if (lote.coincidenciasVistas) for (const id of vistos) lote.coincidenciasVistas.add(id);
    return resultado;
}

export async function guardarFilasImportadas(cliente, tabla, filas, verificarSesion = () => {}, insertarFilas) {
    const ids = filas.map(fila => fila.id);
    verificarSesion();
    const previas = await consultarIds(cliente, tabla, ids);
    const pendientes = filas.filter(fila => !previas.has(fila.id));
    if (!pendientes.length) return { confirmadas: previas.size, nuevas: 0 };

    verificarSesion();
    try {
        const { data, error } = await (insertarFilas ? insertarFilas(pendientes) : cliente.from(tabla).insert(pendientes));
        if (error) throw error;
        return { confirmadas: filas.length, nuevas: insertarFilas ? data : pendientes.length };
    } catch (error) {
        verificarSesion();
        const confirmadas = await consultarIds(cliente, tabla, ids);
        if (confirmadas.size !== ids.length) throw error;
        return { confirmadas: confirmadas.size, nuevas: null };
    }
}
