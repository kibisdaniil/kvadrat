import { createApp } from './app.js';
import { config } from './config.js';
import { startBackground } from './bootstrap.js';

startBackground();
createApp().listen(config.port, () => console.log(`Квадрат API: http://localhost:${config.port}`));
