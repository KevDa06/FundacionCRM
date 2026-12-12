// Ejecutar antes de npm ci. No imprimir coincidencias ni valores de configuración.
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { esClavePrivilegiadaSupabase } from '../src/utils/credenciales.js';

const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const sheet = 'https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz';
for (const [path, pkg] of Object.entries(packages)) {
    if (!path) continue;
    const origen = path === 'node_modules/xlsx'
        ? pkg.resolved === sheet
        : pkg.resolved?.startsWith('https://registry.npmjs.org/');
    if (!origen || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(pkg.integrity)) {
        throw new Error('Revisar origen e integridad SHA-512 en package-lock.json');
    }
}

const firmas = /sb_secret_[\w-]{16,}|github_pat_\w{30,}|gh[pousr]_\w{30,}|-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----|postgres(?:ql)?:\/\/[^:\s/]+:(?!\$\{DB_PASSWORD\}@)[^\s/@]+@/;
const jwt = /eyJ[\w-]+\.[\w-]+\.[\w-]+/g;
const archivos = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
for (const ruta of archivos) {
    if (/(^|\/)\.env(?:\.|$)/.test(ruta) && ruta !== '.env.example') {
        throw new Error('Se detectó un archivo de entorno versionado.');
    }
    if (!lstatSync(ruta).isFile()) throw new Error("Revisar archivo especial antes de analizarlo.");
    const archivo = readFileSync(ruta);
    if (archivo.includes(0)) continue;
    const texto = archivo.toString();
    if (firmas.test(texto) || texto.match(jwt)?.some(esClavePrivilegiadaSupabase)) {
        throw new Error('Posible secreto en ' + JSON.stringify(ruta) + '. Revisar en privado.');
    }
}
console.log('Orígenes e integridad comprobados. Sin coincidencias de las firmas de secretos.');
