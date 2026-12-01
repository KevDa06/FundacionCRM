/**
 * Orquestador Principal de la Aplicación (FundaciónCRM)
 * Ensambla eventos globales, puente de interfaz y ciclo de vida de sesión.
 */
import {
    registrarEventosGlobales,
    registrarEventoEnterLogin,
    registrarEventoResizeGraficos,
    registrarPuenteWindow
} from './app/eventBindings.js';
import {
    iniciarApp as iniciarAppCicloVida,
    registrarCicloDeVida
} from './app/lifecycle.js';

export function iniciarApp() {
    return iniciarAppCicloVida({
        onDespuesDeSincronizar: registrarEventoResizeGraficos
    });
}

registrarPuenteWindow();
registrarEventosGlobales();
registrarCicloDeVida({
    onAntesDeSesion: registrarEventoEnterLogin,
    onDespuesDeSincronizar: registrarEventoResizeGraficos
});
