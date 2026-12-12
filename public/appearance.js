// Ejecutar antes de cargar los estilos, también si el almacenamiento está restringido.
(() => {
    const key = 'crm.apariencia';
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    let preference = 'auto';
    function apply(value) {
        preference = ['light', 'dark'].includes(value) ? value : 'auto';
        const root = document.documentElement;
        const theme = preference === 'auto' ? (media.matches ? 'dark' : 'light') : preference;
        document.querySelectorAll('[data-appearance]').forEach(select => { select.value = preference; });
        if (root.dataset.theme !== theme) {
            root.dataset.theme = theme;
            window.dispatchEvent(new Event('crm:theme'));
        }
    }
    try { apply(localStorage.getItem(key)); } catch { apply('auto'); }
    media.addEventListener('change', () => apply(preference));
    addEventListener('storage', event => {
        if (event.key === key || event.key === null) apply(event.newValue);
    });
    addEventListener('DOMContentLoaded', () => apply(preference));
    document.addEventListener('change', event => {
        if (!event.target.matches('[data-appearance]')) return;
        apply(event.target.value);
        try { localStorage.setItem(key, preference); } catch { /* Solo esta pestaña. */ }
    });
})();
