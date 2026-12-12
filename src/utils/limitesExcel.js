const MAX_EXPANDIDO = 48 * 1024 * 1024;
const MAX_ENTRADAS = 512;

export async function verificarContenedorExcel(buffer, nombre) {
    const zip = new DataView(buffer);
    const esZip = zip.byteLength >= 4 && zip.getUint32(0, true) === 0x04034b50;
    if (!esZip && !nombre.toLowerCase().endsWith('.xlsx')) return;
    const invalido = () => new Error('Libro comprimido inválido o demasiado grande.');
    if (!esZip || zip.byteLength < 22) throw invalido();

    let fin = zip.byteLength - 22;
    const minimo = Math.max(0, fin - 65535);
    while (fin >= minimo && (zip.getUint32(fin, true) !== 0x06054b50 ||
        fin + 22 + zip.getUint16(fin + 20, true) !== zip.byteLength)) fin--;
    if (fin < minimo || zip.getUint32(fin + 4, true) !== 0) throw invalido();

    const total = zip.getUint16(fin + 10, true);
    let cursor = zip.getUint32(fin + 16, true);
    if (!total || total > MAX_ENTRADAS || total !== zip.getUint16(fin + 8, true) ||
        cursor + zip.getUint32(fin + 12, true) !== fin) throw invalido();
    const comienzo = cursor;
    let expandido = 0;
    const partes = [];
    for (let i = 0; i < total; i++) {
        if (cursor + 46 > fin || zip.getUint32(cursor, true) !== 0x02014b50) throw invalido();
        const flags = zip.getUint16(cursor + 8, true);
        const metodo = zip.getUint16(cursor + 10, true);
        const comprimido = zip.getUint32(cursor + 20, true);
        const bytes = zip.getUint32(cursor + 24, true);
        const local = zip.getUint32(cursor + 42, true);
        if (flags & 1 || ![0, 8].includes(metodo) || local + 30 > comienzo ||
            zip.getUint32(local, true) !== 0x04034b50 || zip.getUint16(local + 6, true) !== flags ||
            zip.getUint16(local + 8, true) !== metodo) throw invalido();
        const inicio = local + 30 + zip.getUint16(local + 26, true) + zip.getUint16(local + 28, true);
        if (inicio + comprimido > comienzo ||
            (!(flags & 8) && (zip.getUint32(local + 18, true) !== comprimido ||
                zip.getUint32(local + 22, true) !== bytes))) throw invalido();
        partes.push({ inicio, comprimido, bytes, metodo });
        expandido += bytes;
        if (expandido > MAX_EXPANDIDO) throw invalido();
        cursor += 46 + zip.getUint16(cursor + 28, true) + zip.getUint16(cursor + 30, true) +
            zip.getUint16(cursor + 32, true);
    }
    if (cursor !== fin) throw invalido();

    // Verificar también la salida real. La longitud declarada en el ZIP no es confiable.
    for (const { inicio, comprimido, bytes, metodo } of partes) {
        if (metodo === 0) {
            if (comprimido !== bytes) throw invalido();
            continue;
        }
        if (typeof DecompressionStream !== 'function') {
            throw new Error('Este navegador no puede verificar libros comprimidos. Usa CSV para importar.');
        }
        const lector = new Blob([new Uint8Array(buffer, inicio, comprimido)]).stream()
            .pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        let leidos = 0;
        try {
            while (true) {
                const { value, done } = await lector.read();
                if (done) break;
                leidos += value.byteLength;
                if (leidos > bytes) {
                    await lector.cancel();
                    throw invalido();
                }
            }
        } catch {
            throw invalido();
        } finally {
            lector.releaseLock();
        }
        if (leidos !== bytes) throw invalido();
    }
}
