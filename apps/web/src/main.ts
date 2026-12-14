import { createApp } from "vue";
import { createRouter, createWebHashHistory, createWebHistory } from "vue-router";
import { IS_DEMO_MODE } from "./api";
import {
  NA,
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
  NCollapseTransition,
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
  NPagination,
  NPopconfirm,
  NPopover,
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
  NSpin,
  NSplit,
  NStatistic,
  NSwitch,
  NTable,
  NTag,
  NThing,
  NTimeline,
  NTimelineItem,
  NTab,
  NTabPane,
  NTabs,
  NTooltip,
  NTree,
  NTreeSelect,
  NUpload,
  NH1,
  NH3,
  NText,
  NGlobalStyle,
  NResult,
} from "naive-ui";
import App from "./App.vue";
import KbIcon from "./components/KbIcon.vue";
import KbPageShell from "./components/KbPageShell.vue";
import { routes } from "./router";
import { webModules } from "./modules";
import "./style.css";
import "./board-layout.css";
import "./list-layout.css";
import "./styles/docs-layout.css";
import "./styles/roadmap-layout.css";
import "./styles/timeline-layout.css";
import "./styles/calendar-layout.css";
import "./theme.css";

const router = createRouter({
  history: IS_DEMO_MODE ? createWebHashHistory() : createWebHistory(),
  routes,
});
router.beforeEach((to) => {
  const name = typeof to.name === "string" ? to.name : "";
  if (name && !webModules.isRouteEnabled(name)) {
    const pid = typeof to.params.pid === "string" ? to.params.pid : "";
    return pid ? `/projects/${pid}/roadmaps` : "/";
  }
  return true;
});
void webModules.syncFromServer();
const app = createApp(App);
app.use(router);
app.component("KbIcon", KbIcon);
app.component("KbPageShell", KbPageShell);
app.component("NConfigProvider", NConfigProvider);
app.component("NDialogProvider", NDialogProvider);
app.component("NMessageProvider", NMessageProvider);
app.component("NLoadingBarProvider", NLoadingBarProvider);
for (const [name, component] of Object.entries({
  NA,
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
  NCollapseTransition,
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
  NPagination,
  NPopconfirm,
  NPopover,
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
  NSpin,
  NSplit,
  NStatistic,
  NSwitch,
  NTable,
  NTag,
  NThing,
  NTimeline,
  NTimelineItem,
  NTab,
  NTabPane,
  NTabs,
  NTooltip,
  NTree,
  NTreeSelect,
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
