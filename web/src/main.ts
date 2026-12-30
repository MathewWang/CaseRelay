import Team from "./team/Team.vue";
import { cloud } from "./connection";
import { createApp } from "vue";
import App from "./App.vue";
import "./styles.css";
import { note } from "./workspace";
const app = createApp(cloud ? Team : App);
app.config.errorHandler = (err) =>
  note(err instanceof Error ? err.message : String(err));
app.mount("#app");
