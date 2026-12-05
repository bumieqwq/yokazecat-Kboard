import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import {
  NAlert,
  NBadge,
  NBreadcrumb,
  NBreadcrumbItem,
  NButton,
  NButtonGroup,
  NCard,
  NCheckbox,
  NCheckboxGroup,
  NCode,
  NCollapse,
  NCollapseItem,
  NConfigProvider,
  NDatePicker,
  NColorPicker,
  NDataTable,
  NDialogProvider,
  NDropdown,
  NDivider,
  NDrawer,
  NDrawerContent,
  NEmpty,
  NEllipsis,
  NFlex,
  NForm,
  NFormItem,
  NGrid,
  NGridItem,
  NInput,
  NInputNumber,
  NImage,
  NDynamicInput,
  NDynamicTags,
  NIcon,
  NLayout,
  NLayoutContent,
  NLayoutHeader,
  NLayoutSider,
  NLoadingBarProvider,
  NMenu,
  NMessageProvider,
  NModal,
  NNumberAnimation,
  NDescriptions,
  NDescriptionsItem,
  NList,
  NListItem,
  NPopconfirm,
  NPopselect,
  NProgress,
  NP,
  NPageHeader,
  NRadioButton,
  NRadioGroup,
  NSelect,
  NAvatar,
  NScrollbar,
  NSkeleton,
  NSpace,
  NStatistic,
  NSwitch,
  NTag,
  NTimeline,
  NTimelineItem,
  NTab,
  NTabPane,
  NTabs,
  NTooltip,
  NUpload,
  NH1,
  NH3,
  NText,
  NGlobalStyle,
  NResult,
} from "naive-ui";
import App from "./App.vue";
import KbIcon from "./components/KbIcon.vue";
import { routes } from "./router";
import { webModules } from "./modules";
import "./style.css";
import "./board-layout.css";
import "./list-layout.css";
import "./theme.css";

const router = createRouter({ history: createWebHistory(), routes });
router.beforeEach((to) => {
  const name = typeof to.name === "string" ? to.name : "";
  if (name && !webModules.isRouteEnabled(name)) {
    const pid = typeof to.params.pid === "string" ? to.params.pid : "";
    return pid ? `/projects/${pid}/board` : "/";
  }
  return true;
});
void webModules.syncFromServer();
const app = createApp(App);
app.use(router);
app.component("KbIcon", KbIcon);
app.component("NConfigProvider", NConfigProvider);
app.component("NDialogProvider", NDialogProvider);
app.component("NMessageProvider", NMessageProvider);
app.component("NLoadingBarProvider", NLoadingBarProvider);
for (const [name, component] of Object.entries({
  NAlert,
  NBadge,
  NBreadcrumb,
  NBreadcrumbItem,
  NButton,
  NButtonGroup,
  NCard,
  NCheckbox,
  NCheckboxGroup,
  NCode,
  NCollapse,
  NCollapseItem,
  NDatePicker,
  NColorPicker,
  NDataTable,
  NDropdown,
  NDivider,
  NDrawer,
  NDrawerContent,
  NEmpty,
  NEllipsis,
  NFlex,
  NForm,
  NFormItem,
  NGrid,
  NGridItem,
  NInput,
  NInputNumber,
  NImage,
  NDynamicInput,
  NDynamicTags,
  NIcon,
  NLayout,
  NLayoutContent,
  NLayoutHeader,
  NLayoutSider,
  NMenu,
  NModal,
  NNumberAnimation,
  NDescriptions,
  NDescriptionsItem,
  NList,
  NListItem,
  NPopconfirm,
  NPopselect,
  NProgress,
  NP,
  NPageHeader,
  NRadioButton,
  NRadioGroup,
  NSelect,
  NAvatar,
  NScrollbar,
  NSkeleton,
  NSpace,
  NStatistic,
  NSwitch,
  NTag,
  NTimeline,
  NTimelineItem,
  NTab,
  NTabPane,
  NTabs,
  NTooltip,
  NUpload,
  NH1,
  NH3,
  NText,
  NGlobalStyle,
  NResult,
})) {
  app.component(name, component);
}
app.mount("#app");
