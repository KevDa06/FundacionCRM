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

export async function guardarDonacionesImportadas(cliente, filas, verificarSesion = () => {}) {
    const lote = await Promise.all(filas.map(async fila => ({
        ...fila, id: await idImportacion('donacion-v1', camposIdentidadDonacion(fila))
    })));
    const unicas = [...new Map(lote.map(fila => [fila.id, fila])).values()];
    const ids = unicas.map(fila => fila.id);
    verificarSesion();
    const previas = await consultarIds(cliente, 'donaciones', ids);
    const pendientes = unicas.filter(fila => !previas.has(fila.id));
    if (!pendientes.length) return { confirmadas: previas.size, nuevas: 0 };

    verificarSesion();
    try {
        const { error } = await cliente.from('donaciones').insert(pendientes);
        if (error) throw error;
        return { confirmadas: unicas.length, nuevas: pendientes.length };
    } catch (error) {
        verificarSesion();
        const confirmadas = await consultarIds(cliente, 'donaciones', ids);
        if (confirmadas.size !== ids.length) throw error;
        return { confirmadas: confirmadas.size, nuevas: null };
    }
}
