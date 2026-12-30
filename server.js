import { createApp } from "./src/app.js";
const port = Number(process.env.PORT || 4317);
const app = createApp({ port, dir: process.env.DATA_DIR || ".data" });
console.log(await app.listen({ port, host: "127.0.0.1" }));
