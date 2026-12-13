import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { esClavePrivilegiadaSupabase } from './src/utils/credenciales.js';

export default defineConfig({
  envPrefix: ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_ENABLE_MOCK'],
  build: { license: { fileName: 'THIRD-PARTY.md' } },
  worker: { format: 'es' },
  plugins: [
    {
      name: 'crm-avisos-tipograficos',
      apply: 'build',
      generateBundle() {
        const avisos = [
          ['Font Awesome Free 6.4.0', './src/styles/icons/LICENSE.txt'],
          ['Plus Jakarta Sans', './node_modules/@fontsource-variable/plus-jakarta-sans/LICENSE'],
          ['Tailwind CSS', './node_modules/tailwindcss/LICENSE']
        ];
        const source = avisos.map(([nombre, archivo]) =>
          nombre + '\n\n' + readFileSync(new URL(archivo, import.meta.url), 'utf8')
        ).join('\n\n');
        this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-STYLES.txt', source });
      }
    },
    {
      name: 'crm-configuracion-publica',
      configResolved({ env, envPrefix }) {
        // Vite compara prefijos. Excluir también cualquier sufijo no previsto.
        for (const key of Object.keys(env)) {
          if (key.startsWith('VITE_') && !envPrefix.includes(key)) delete env[key];
        }
        if (esClavePrivilegiadaSupabase(env.VITE_SUPABASE_ANON_KEY)) {
          throw new Error('Clave privilegiada en la configuración pública de Supabase.');
        }
        if (env.VITE_SUPABASE_URL) {
          const url = URL.parse(env.VITE_SUPABASE_URL);
          if (!url || url.username || url.password || url.search || url.hash) {
            throw new Error('URL pública de Supabase inválida o con credenciales.');
          }
        }
      }
    },
    tailwindcss(),
    {
      // Solo se compilan los atributos estáticos de index.html. Vite extrae
      // el módulo al bundle y la CSP puede rechazar cualquier script inline.
      name: 'crm-eventos-estaticos',
      apply: 'build',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          const eventos = [];
          const pagina = html.replace(/\son(click|change|submit|input)="([^"]+)"/g, (_, tipo, codigo) => {
            const atributo = `data-crm-${tipo}="${eventos.length}"`;
            eventos.push(`document.querySelector('[${atributo}]').addEventListener('${tipo}', function(event) { ${codigo} });`);
            return ' ' + atributo;
          });
          return pagina.replace('</body>', `<script type="module">${eventos.join('\n')}</script></body>`);
        }
      }
    },
  ],
  // No incluir diagnósticos de proveedor ni objetos de usuario en el navegador de producción.
  esbuild: { drop: ['console'] },
  server: {
    host: '0.0.0.0',
    port: 3000
  }
});
