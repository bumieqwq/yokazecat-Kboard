import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import {
  NAlert,
  NButton,
  NButtonGroup,
  NCard,
  NCheckbox,
  NCollapse,
  NCollapseItem,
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
  NLayout,
  NLayoutSider,
  NMenu,
  NMessageProvider,
  NModal,
  NDescriptions,
  NDescriptionsItem,
  NList,
  NListItem,
  NPopconfirm,
  NProgress,
  NSelect,
  NSkeleton,
  NStatistic,
  NSwitch,
  NTag,
  NTimeline,
  NTimelineItem,
  NTab,
  NTabPane,
  NTabs,
  NTooltip,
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
  NCollapse,
  NCollapseItem,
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
  NLayout,
  NLayoutSider,
  NMenu,
  NModal,
  NDescriptions,
  NDescriptionsItem,
  NList,
  NListItem,
  NPopconfirm,
  NProgress,
  NSelect,
  NSkeleton,
  NStatistic,
  NSwitch,
  NTag,
  NTimeline,
  NTimelineItem,
  NTab,
  NTabPane,
  NTabs,
  NTooltip,
})) {
  app.component(name, component);
}
app.mount("#app");
