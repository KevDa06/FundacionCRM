import { describe, it, expect } from 'vitest';
import {
    normalizarVinculaciones,
    coincideFiltroVinculacion,
    formatearVinculacionesTexto
} from '../../src/utils/vinculaciones.js';
import {
    filtrarDonantes,
    ordenarDonantes,
    filtrarDonaciones,
    ordenarDonaciones,
    construirChipsDonantes,
    construirChipsDonaciones
} from '../../src/utils/filtros.js';

describe('Filtros avanzados, ordenamiento y vinculación multi-rol (Vitest)', () => {
    it('mantiene una sola persona con ambos roles Padrino y Beneficiario sin duplicarla', () => {
        const persona = {
            id: 'p-1',
            nombre: 'Camilo Restrepo',
            documento: '10305070',
            tipo: 'Natural',
            telefono: '3005556677',
            correo: 'camilo@ejemplo.com',
            periodicidad: 'Mensual',
            estado: 'Activo',
            vinculaciones: normalizarVinculaciones('Padrino, Beneficiario, padrino')
        };

        expect(persona.vinculaciones).toEqual(['Padrino', 'Beneficiario']);
        expect(formatearVinculacionesTexto(persona)).toBe('Padrino y Beneficiario');
        expect(coincideFiltroVinculacion(persona, 'padrino')).toBe(true);
        expect(coincideFiltroVinculacion(persona, 'beneficiario')).toBe(true);
        expect(coincideFiltroVinculacion(persona, 'ambos')).toBe(true);
        expect(coincideFiltroVinculacion(persona, 'solo_padrino')).toBe(false);
    });

    it('filtra y ordena donantes y donaciones de forma combinada y determinista', () => {
        const donantes = [
            {
                id: '1',
                nombre: 'Elena Rojas',
                documento: '111',
                tipo: 'Natural',
                telefono: '3001111111',
                correo: 'elena@ejemplo.com',
                periodicidad: 'Mensual',
                estado: 'Activo',
                vinculaciones: ['Padrino'],
                created_at: '2026-01-15T00:00:00Z'
            },
            {
                id: '2',
                nombre: 'Carlos Silva',
                documento: '222',
                tipo: 'Natural',
                telefono: '3002222222',
                correo: 'carlos@ejemplo.com',
                periodicidad: 'Trimestral',
                estado: 'Activo',
                vinculaciones: ['Padrino', 'Beneficiario'],
                created_at: '2026-02-15T00:00:00Z'
            }
        ];

        const filtrados = filtrarDonantes(donantes, { vinculacion: 'padrino', tipo: 'Natural' });
        expect(filtrados.map((d) => d.id)).toEqual(['1', '2']);
        expect(ordenarDonantes(filtrados, 'nombre_asc').map((d) => d.id)).toEqual(['2', '1']);
        expect(ordenarDonantes(filtrados, 'creacion_desc').map((d) => d.id)).toEqual(['2', '1']);

        const donaciones = [
            { id: 'x1', donante_id: '1', fecha: '2026-04-01', monto: 50, moneda_aporte: 'USD', medio: 'Tarjeta', destinacion: 'Becas' },
            { id: 'x2', donante_id: '2', fecha: '2026-04-10', monto: 120000, moneda_aporte: 'COP', medio: 'PSE', destinacion: 'Becas' }
        ];

        const donFiltradas = filtrarDonaciones(donaciones, donantes, {
            destinacion: 'Becas',
            vinculacion: 'ambos',
            fechaDesde: '2026-04-05'
        });
        expect(donFiltradas.map((d) => d.id)).toEqual(['x2']);

        const ordenadasMonto = ordenarDonaciones(donaciones, donantes, 'monto_desc', { COP: 1, USD: 4000, EUR: 4400 });
        expect(ordenadasMonto.map((d) => d.id)).toEqual(['x1', 'x2']);

        expect(construirChipsDonantes({ vinculacion: 'ambos' }, 'creacion_desc')).toHaveLength(2);
        expect(construirChipsDonaciones({ destinacion: 'Becas', moneda: 'USD' }, 'monto_desc')).toHaveLength(3);
    });
});
