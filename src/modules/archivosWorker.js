import { serializarInforme } from './exportacion/serializar.js';
import { leerArchivoImportacion } from './importacion/lectura.js';

self.onmessage = async ({ data }) => {
    try {
        const resultado = data.operacion === 'exportar'
            ? await serializarInforme(data.formato, data.columnas, data.datos, data.agrupar)
            : await leerArchivoImportacion(data.archivo, data.tipo);
        self.postMessage({ resultado });
    } catch (error) {
        self.postMessage({ error: error instanceof Error ? error.message : 'No se pudo procesar el archivo.' });
    }
};
