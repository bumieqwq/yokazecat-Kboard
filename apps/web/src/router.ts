import type { RouteRecordRaw } from "vue-router";
import { webModules } from "./modules";

export const routes: RouteRecordRaw[] = webModules.buildRoutes({
  path: "/:pathMatch(.*)*",
  name: "not-found",
  component: () => import("./views/NotFoundView.vue"),
});
