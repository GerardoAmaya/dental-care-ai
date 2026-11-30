// Prepara dental_test desde la línea de comandos (Playwright de la web lo usa
// antes de levantar la API): base nueva, migraciones, dental_app y semilla.
import setup from './global-setup.js';

await setup();
console.log('dental_test lista.');
