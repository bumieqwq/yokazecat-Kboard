<script setup lang="ts">
import { useRoute, useRouter } from "vue-router";
import KbIcon from "./KbIcon.vue";
import { useTheme } from "../composables/useTheme";
const route = useRoute(); const router = useRouter();
const { mode, cycle } = useTheme();
const themeName = () => mode.value === "system" ? "跟随系统" : mode.value === "dark" ? "深色" : "浅色";
</script>

<template>
  <nav class="global-nav" aria-label="全局导航">
    <n-button text aria-label="看板首页" @click="router.push('/')"><span class="brand"><KbIcon name="ic:round-view-kanban" />看板</span></n-button>
    <n-button data-testid="nav-settings" :type="route.path === '/settings/mcp' ? 'primary' : 'default'" @click="router.push('/settings/mcp')">设置</n-button>
    <n-button data-testid="nav-inbox" :type="route.path === '/inbox' ? 'primary' : 'default'" @click="router.push('/inbox')">收件箱</n-button>
    <n-button data-testid="nav-reports" :type="route.path === '/reports/sla' ? 'primary' : 'default'" @click="router.push('/reports/sla')">SLA 报表</n-button>
    <n-button v-if="typeof route.params.pid === 'string'" data-testid="nav-sprints" :type="route.path.endsWith('/sprints') ? 'primary' : 'default'" @click="router.push(`/projects/${route.params.pid}/sprints`)">迭代</n-button>
    <n-button v-if="typeof route.params.pid === 'string'" data-testid="nav-releases" :type="route.path.endsWith('/releases') ? 'primary' : 'default'" @click="router.push(`/projects/${route.params.pid}/releases`)">版本</n-button>
    <n-button v-if="typeof route.params.pid === 'string'" data-testid="nav-project-reports" :type="route.path.endsWith('/reports') ? 'primary' : 'default'" @click="router.push(`/projects/${route.params.pid}/reports`)">项目报表</n-button>
    <n-button v-if="typeof route.params.pid === 'string'" data-testid="nav-project-settings" :type="route.path.endsWith('/settings') ? 'primary' : 'default'" @click="router.push(`/projects/${route.params.pid}/settings`)">项目设置</n-button>
    <n-button v-if="typeof route.params.pid === 'string'" data-testid="project-backups-link" :type="route.path.endsWith('/backups') ? 'primary' : 'default'" @click="router.push(`/projects/${route.params.pid}/backups`)">备份</n-button>
    <span class="global-nav-spacer" />
    <n-button data-testid="theme-toggle" aria-label="切换主题" :title="`当前：${themeName()}（点击切换）`" quaternary @click="cycle"><template #icon><KbIcon :name="mode === 'dark' ? 'ic:round-dark-mode' : mode === 'light' ? 'ic:round-light-mode' : 'ic:round-brightness-auto'" /></template></n-button>
  </nav>
</template>
