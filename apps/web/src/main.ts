import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import {
  NAlert,
  NButton,
  NButtonGroup,
  NCard,
  NCheckbox,
  NConfigProvider,
  NDatePicker,
  NDataTable,
  NDialogProvider,
  NDivider,
  NDrawer,
  NDrawerContent,
  NEmpty,
  NForm,
  NFormItem,
  NInput,
  NInputNumber,
  NMessageProvider,
  NModal,
  NProgress,
  NSelect,
  NSkeleton,
  NSwitch,
  NTag,
} from "naive-ui";
import App from "./App.vue";
import KbIcon from "./components/KbIcon.vue";
import { routes } from "./router";
import "./style.css";
import "./board-layout.css";
import "./list-layout.css";
import "./theme.css";

const router = createRouter({ history: createWebHistory(), routes });
const app = createApp(App);
app.use(router);
app.component("KbIcon", KbIcon);
app.component("NConfigProvider", NConfigProvider);
app.component("NDialogProvider", NDialogProvider);
app.component("NMessageProvider", NMessageProvider);
for (const [name, component] of Object.entries({
  NAlert,
  NButton,
  NButtonGroup,
  NCard,
  NCheckbox,
  NDatePicker,
  NDataTable,
  NDivider,
  NDrawer,
  NDrawerContent,
  NEmpty,
  NForm,
  NFormItem,
  NInput,
  NInputNumber,
  NModal,
  NProgress,
  NSelect,
  NSkeleton,
  NSwitch,
  NTag,
})) {
  app.component(name, component);
}
app.mount("#app");
