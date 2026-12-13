import { afterAll, beforeAll, expect, it } from 'vitest';
import { clients, connect, denied, login, ok } from './fixtures.js';
import { recopilarPaginas } from '../../src/modules/exportacion/archivos.js';

const registros = Array.from({ length: 1053 }, (_, i) => ({
    id: '41960000-0000-4000-8000-' + i.toString(16).padStart(12, '0'),
    nombre: 'Lote sintético informe',
    documento: 'INFTEST-' + i,
    fecha_registro: '2042-01-02',
    vinculaciones: i % 25 ? ['Padrino'] : ['Beneficiario']
}));
const aportes = registros.flatMap((d, i) => i % 4 ? [
    { donante_id: d.id, monto: i + 1, moneda_aporte: 'COP', fecha: '2042-02-03', destinacion: 'Sintética A' },
    { donante_id: d.id, monto: 0.07, moneda_aporte: 'USD', fecha: '2042-02-09', destinacion: 'Sintética B' },
    { donante_id: d.id, monto: 3, moneda_aporte: 'EUR', fecha: '2042-03-03', destinacion: 'Sintética A' }
] : []);
const base = {
    p_desde: '2042-02-01', p_hasta: '2042-02-28', p_personal: [], p_ids: null,
    p_nombre: registros[0].nombre, p_tipo_persona: '', p_vinculo: '', p_estado: '', p_periodicidad: '',
    p_moneda: '', p_destinacion: '', p_medio: ''
};

beforeAll(async () => {
    await connect();
    for (const [tabla, filas] of [['donantes', registros], ['donaciones', aportes]]) {
        for (let i = 0; i < filas.length; i += 250) await ok(clients.operador.from(tabla).insert(filas.slice(i, i + 250)));
    }
});

afterAll(async () => {
    // Las otras suites comprueban totales globales en la misma base desechable.
    if (!clients.admin) return;
    for (let i = 0; i < registros.length; i += 80) {
        await ok(clients.admin.from('donantes').delete().in('id', registros.slice(i, i + 80).map(d => d.id)));
    }
});

function pagina(tipo, offset, limite, opciones = {}) {
    return ok(clients.operador.rpc('listar_informe_crm', { ...base, ...opciones, p_tipo: tipo, p_offset: offset, p_limite: limite }));
}

it('conserva el orden y los totales de 1053 homónimos en las páginas de los cuatro informes', async () => {
    const detalle = [];
    for (let i = 0; ; i += 400) {
        const lote = await ok(clients.operador.from('donaciones').select('id,donante_id,fecha,monto,moneda_aporte')
            .gte('fecha', base.p_desde).lte('fecha', base.p_hasta).order('id').range(i, i + 399));
        detalle.push(...lote);
        if (lote.length < 400) break;
    }
    const porDonante = Map.groupBy(detalle, d => d.donante_id);
    for (const [tipo, limite] of [['resumen', 137], ['seguimiento', 257], ['padrinos', 499], ['actividad', 500]]) {
        const esperados = tipo === 'padrinos' ? registros.filter(d => d.vinculaciones.includes('Padrino')) : registros;
        const filas = [];
        for (let i = 0; i < esperados.length; i += limite) {
            const p = await pagina(tipo, i, limite);
            expect(p.total).toBe(esperados.length);
            expect(p.filas).toHaveLength(Math.min(limite, esperados.length - i));
            filas.push(...p.filas);
        }
        expect(filas.map(f => f.id)).toEqual(esperados.map(d => d.id));
        for (const fila of filas) {
            const donaciones = porDonante.get(fila.id) || [];
            const totales = {};
            for (const d of donaciones) totales[d.moneda_aporte] = (totales[d.moneda_aporte] || 0) + d.monto;
            expect(fila.cantidad).toBe(donaciones.length);
            expect(fila.totales).toEqual(totales);
        }
    }
    const historial = await recopilarPaginas((offset, limite) => pagina('historial', offset, limite), { limite: 299 });
    expect(historial.map(d => d.id).sort()).toEqual(detalle.map(d => d.id).sort());
});

it('exporta todas las filas anunciadas aunque el servidor recorte el tamaño solicitado', async () => {
    const filas = await recopilarPaginas((offset, limite) => pagina('actividad', offset, limite), { limite: 700 });
    expect(filas.map(d => d.id)).toEqual(registros.map(d => d.id));
});

it('exporta más de 1000 coincidencias autorizadas por filtros del servidor y genera el CSV completo', async () => {
    const p_filtros = { termino: 'INFTEST-', vinculacion: 'padrino' };
    const esperados = registros.filter(d => d.vinculaciones.includes('Padrino'));
    const filas = await recopilarPaginas((offset, limite) => pagina('actividad', offset, limite, { p_nombre: '', p_filtros }));
    expect(filas.map(d => d.id)).toEqual(esperados.map(d => d.id));
    expect(filas.every(f => f.documento === null)).toBe(true);
    const { serializarInforme } = await import('../../src/modules/exportacion/serializar.js');
    const columnas = ['Identificador', 'Donaciones'].map(titulo => ({ titulo }));
    const csv = await serializarInforme('csv', columnas, filas.map(f => ({ fila: { Identificador: f.id, Donaciones: f.cantidad } })));
    const lineas = (await csv.text()).split('\r\n');
    expect(lineas).toHaveLength(esperados.length + 1);
    expect(new Set(lineas.slice(1).map(linea => linea.split(',')[0])).size).toBe(esperados.length);
    console.log('CSV filtrado', { filas: lineas.length - 1, bytes: csv.size });
    await denied(clients.lector.rpc('listar_informe_crm', { ...base, p_filtros, p_tipo: 'actividad', p_offset: 0, p_limite: 500 }));
});

it('intersecta los filtros activos de donaciones con el rango del informe', async () => {
    const filtros = {
        termino: 'Lote sintetico informe', vinculacion: 'padrino', destinacion: 'Sintética B', moneda: 'USD',
        mes: '2042-02', fechaDesde: '2042-02-09', fechaHasta: '2042-02-10'
    };
    const filas = await recopilarPaginas((offset, limite) => pagina('historial', offset, limite, { p_filtros: filtros }), { limite: 310 });
    const esperados = aportes.filter(a => a.moneda_aporte === 'USD' &&
        registros.find(d => d.id === a.donante_id).vinculaciones.includes('Padrino'));
    expect(filas.map(f => f.donante_id).sort()).toEqual(esperados.map(a => a.donante_id).sort());
    expect(filas.every(f => f.moneda_aporte === 'USD' && f.fecha === '2042-02-09')).toBe(true);
    expect(await pagina('destinaciones', 0, 500, { p_filtros: filtros })).toMatchObject({
        total: 1,
        filas: [{ destinacion: 'Sintética B', moneda_aporte: 'USD', cantidad: esperados.length, monto: (esperados.length * 7) / 100 }]
    });
});

it('limita los identificadores por solicitud y respeta la selección en todos los lotes', async () => {
    const { recopilarInforme } = await import('../../src/modules/exportacion/informes.js');
    const ids = registros.map(r => r.id).reverse();
    const lotes = [];
    const seleccionados = await recopilarInforme(({ ids, offset, limite }) => {
        lotes.push(ids.length);
        return pagina('resumen', offset, limite, { p_ids: ids });
    }, { ids: [...ids, ids[0]], tipo: 'resumen' });
    expect(lotes).toEqual([200, 200, 200, 200, 200, 53]);
    expect(seleccionados.map(d => d.id)).toEqual(registros.map(d => d.id));
    const { error } = await clients.operador.rpc('listar_informe_crm', {
        ...base, p_ids: ids, p_tipo: 'resumen', p_offset: 0, p_limite: 500
    });
    expect(error?.code).toBe('22023');

    const detalle = await recopilarPaginas((offset, limite) => pagina('historial', offset, limite));
    const seleccion = detalle.filter(d => d.moneda_aporte === 'USD').slice(0, 401).map(d => d.id);
    const grupo = await recopilarInforme(({ ids, offset, limite }) => pagina('destinaciones', offset, limite, { p_ids: ids }),
        { ids: seleccion, tipo: 'destinaciones' });
    expect(grupo).toMatchObject([{ cantidad: 401, monto: 28.07, moneda_aporte: 'USD' }]);
});

it('consulta las tres fuentes del filtro de próximos tres días', async () => {
    const [programada, recordatorio, ciclo, inactiva] = registros.slice(0, 4);
    await ok(clients.operador.from('donantes').update({ proxima_donacion: '2042-04-01' }).eq('id', programada.id));
    await ok(clients.operador.from('recordatorios_donacion').insert({
        donante_id: recordatorio.id, fecha_recordatorio: '2042-04-01', estado_recordatorio: 'Mensaje enviado'
    }));
    await ok(clients.operador.from('donantes').update({ periodicidad: 'Mensual' }).eq('id', ciclo.id));
    await ok(clients.operador.from('donantes').update({ proxima_donacion: '2042-04-01', estado: 'Inactivo' }).eq('id', inactiva.id));
    const { filas } = await pagina('resumen', 0, 500, {
        p_filtros: { periodicidad: 'proximas3dias', hoy: '2042-04-01' }
    });
    expect(filas.map(f => f.id)).toEqual([programada.id, recordatorio.id, ciclo.id]);
});

it('corta una exportación filtrada si la sesión se revoca entre páginas', async () => {
    const operador = await login('operador');
    const nuevaSesion = await login('operador');
    let consultadas = 0;
    await expect(recopilarPaginas(async (offset, limite) => {
        const respuesta = await operador.session.rpc('listar_informe_crm', {
            ...base, p_tipo: 'actividad', p_filtros: { termino: 'INFTEST-' }, p_offset: offset, p_limite: limite
        });
        if (respuesta.error) throw respuesta.error;
        if (++consultadas === 1) expect((await nuevaSesion.session.auth.signOut({ scope: 'others' })).error).toBeNull();
        return respuesta.data;
    })).rejects.toMatchObject({ code: '42501' });
    expect(consultadas).toBe(1);
});
