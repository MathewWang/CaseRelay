import { startRunner } from "./src/sdk.js";
const runner = await startRunner();
console.log(runner.url);
