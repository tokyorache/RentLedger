// ES-модульная обёртка над UMD-ядром: ядро остаётся тестируемым в Node без сборки.
// В браузере UMD кладёт объект в globalThis.RGCore, в Node ESM — в default импорт модуля.
import * as coreModule from './rg-core.js?v=12';

const core = globalThis.RGCore || coreModule.default;
if (!core) throw new Error('RGCore не загрузился');

export default core;
