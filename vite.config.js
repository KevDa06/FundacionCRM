import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [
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
