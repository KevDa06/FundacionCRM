import { beforeAll, describe, expect, it } from 'vitest';
import { clients, connect, denied, insert, login, ok } from './fixtures.js';

const personas = {};
const resumenParams = {
    p_desde: '2041-01-01', p_hasta: '2041-01-10', p_anterior_desde: '2040-12-01', p_anterior_hasta: '2040-12-31',
    p_serie_desde: '2040-02-01', p_serie_hasta: '2041-01-10', p_actual_corte: '2041-01-10', p_anterior_corte: '2040-12-10'
};
const listaParams = {
    p_desde: '2041-01-01', p_hasta: '2041-01-10', p_busqueda: '', p_aportes: '', p_tipo: '', p_estado: '',
    p_vinculo: '', p_periodicidad: '', p_orden: 'nombre', p_offset: 0, p_limite: 20
};
const informeParams = {
    p_tipo: 'actividad', p_desde: '2041-02-01', p_hasta: '2041-02-10', p_personal: [], p_ids: null,
    p_nombre: 'Sintetica ampliacion', p_tipo_persona: '', p_vinculo: '', p_estado: '', p_periodicidad: '',
    p_moneda: '', p_destinacion: '', p_medio: '', p_offset: 0, p_limite: 20
};

beforeAll(async () => {
    await connect();
    for (const [id, fecha_registro] of Object.entries({ aporta: '2041-01-03', sinAporte: '2041-01-08', anterior: '2040-12-25' })) {
        personas[id] = await insert('donantes', {
            nombre: 'Sintética ampliación ' + id, documento: 'TEST-AMPLIACION-' + id, fecha_registro, vinculaciones: ['Padrino']
        });
    }
    personas.bogota = await insert('donantes', {
        nombre: 'Sintética ampliación Bogotá', fecha_registro: null, created_at: '2041-01-01T02:00:00Z'
    });
    for (const [monto, moneda_aporte, fecha] of [[10000, 'COP', '2041-02-02'], [20, 'USD', '2041-02-03'], [5, 'USD', '2041-02-08']]) {
        await insert('donaciones', { donante_id: personas.aporta.id, monto, moneda_aporte, fecha,
            destinacion: 'General', medio: 'Transferencia', nota: 'Observación sintética para pruebas' });
    }
});

describe('consultas de nuevas altas y aportes bajo RLS', () => {
    it('distingue registro y aporte, cuenta personas únicas y aplica el corte colombiano', async () => {
        const resumen = await ok(clients.lector.rpc('resumen_nuevos_donantes', resumenParams));
        expect(resumen).toMatchObject({
            actual: 2, anterior: 2, con_aportes: 1, anterior_comparable: 0,
            serie: { '2040-12-01': 2, '2041-01-01': 2 }
        });
        const ficha = await ok(clients.lector.rpc('listar_nuevos_donantes', { ...listaParams, p_aportes: 'con' }));
        expect(ficha).toMatchObject({ total: 1, filas: [{
            id: personas.aporta.id, cantidad: 3, fecha_registro: '2041-01-03', primera: '2041-02-02', totales: { COP: 10000, USD: 25 }
        }] });
        const vacios = await ok(clients.lector.rpc('listar_nuevos_donantes', { ...listaParams, p_aportes: 'sin', p_limite: 1 }));
        expect(vacios).toMatchObject({ total: 1, filas: [{ id: personas.sinAporte.id, cantidad: 0, primera: null }] });
    });
    it('consulta el resumen y una página de historial filtrado para una sola persona', async () => {
        const resumen = await ok(clients.lector.rpc('resumen_aportes_persona', {
            p_id: personas.aporta.id, p_mes: '2041-02-01', p_anio: '2041-01-01'
        }));
        expect(resumen).toMatchObject({ cantidad: 3, ultima: '2041-02-08', totales: { COP: 10000, USD: 25 } });
        const { data, count, error } = await clients.lector.from('donaciones').select('fecha,monto,moneda_aporte', { count: 'exact' })
            .eq('donante_id', personas.aporta.id).eq('moneda_aporte', 'USD').order('fecha', { ascending: false }).range(0, 0);
        expect(error).toBeNull();
        expect(count).toBe(2);
        expect(data).toEqual([{ fecha: '2041-02-08', monto: 5, moneda_aporte: 'USD' }]);
    });
    it('exporta filas autorizadas, minimiza los datos personales y registra la operación', async () => {
        await denied(clients.lector.rpc('listar_informe_crm', informeParams));
        await denied(clients.inactivo.rpc('registrar_exportacion_crm', { p_formato: 'csv', p_cantidad: 1 }));
        const seleccion = { ...informeParams, p_ids: [personas.aporta.id, personas.sinAporte.id] };
        const informe = await ok(clients.operador.rpc('listar_informe_crm', { ...seleccion, p_offset: 1, p_limite: 1 }));
        expect(informe).toMatchObject({ total: 2, filas: [{ id: personas.sinAporte.id, cantidad: 0, documento: null }] });
        const personal = await ok(clients.operador.rpc('listar_informe_crm', { ...seleccion, p_personal: ['documento'], p_moneda: 'USD' }));
        expect(personal.filas[0]).toMatchObject({ documento: personas.aporta.documento, cantidad: 2, totales: { USD: 25 } });
        await ok(clients.operador.rpc('registrar_exportacion_crm', { p_formato: 'csv', p_cantidad: 2 }));
        const eventos = await ok(clients.admin.from('auditoria_operaciones').select('datos_nuevos').eq('tabla', 'informes'));
        expect(eventos).toContainEqual({ datos_nuevos: { formato: 'csv', registros: 2 } });
    });
    it('rechaza un cambio concurrente entre la vista previa y la actualización', async () => {
        const previa = personas.anterior;
        const datos = { estado: 'Inactivo' };
        await ok(clients.admin.from('donantes').update({ periodicidad: 'Mensual' }).eq('id', previa.id).select('id'));
        const parche = await ok(clients.operador.from('donantes').update(datos).eq('id', previa.id)
            .eq('updated_at', previa.updated_at).select('id'));
        expect(parche).toEqual([]);
    });
    it('valida destinaciones en la escritura y conserva aportes iguales de filas distintas al reintentar', async () => {
        const destino = await insert('destinaciones', { nombre: 'Destino ampliación verificado' });
        const aporte = {
            id: crypto.randomUUID(), donante_id: personas.aporta.id, fecha: '2041-03-13', monto: 50,
            moneda_aporte: 'EUR', medio: 'Transferencia', destinacion: destino.nombre, comprobante: 'EJEMPLO'
        };
        const filas = [aporte, { ...aporte, id: crypto.randomUUID() }];
        await denied(clients.lector.rpc('guardar_donaciones_asistente', { p_filas: filas }));
        const inexistente = await clients.operador.rpc('guardar_donaciones_asistente', {
            p_filas: [{ ...aporte, destinacion: 'Destino sintético inexistente' }]
        });
        expect(inexistente.error?.code).toBe('23503');
        expect(await ok(clients.operador.rpc('guardar_donaciones_asistente', { p_filas: filas }))).toBe(2);
        expect(await ok(clients.operador.rpc('guardar_donaciones_asistente', { p_filas: filas }))).toBe(0);
    });
    it('interrumpe la lectura operativa tras revocar una sesión entre páginas', async () => {
        const operador = await login('operador');
        const supervisora = await login('operador');
        await ok(operador.session.rpc('listar_informe_crm', { ...informeParams, p_limite: 1 }));
        const salida = await supervisora.session.auth.signOut({ scope: 'others' });
        expect(salida.error).toBeNull();
        await denied(operador.session.rpc('listar_informe_crm', { ...informeParams, p_offset: 1 }));
        const resumen = await ok(operador.session.rpc('resumen_nuevos_donantes', resumenParams));
        expect(resumen.actual).toBe(0);
    });
});
