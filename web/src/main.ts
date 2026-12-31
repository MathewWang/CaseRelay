import Team from "./team/Team.vue";
import { cloud } from "./connection";
import { createApp, h } from "vue";
import ConfirmDialog from "./shared/ConfirmDialog.vue";
import App from "./App.vue";
import "./styles.css";
import { note } from "./workspace";
const app = createApp({
  render: () => [cloud ? h(Team) : h(App), h(ConfirmDialog)],
});
app.config.errorHandler = (err) =>
  note(err instanceof Error ? err.message : String(err));
app.mount("#app");
