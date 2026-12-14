<script lang="ts">
import { addCollection } from "@iconify/vue";

const warnedPrefixes = new Set<string>();

// Iconify API subset pinned in the bundle so icons work offline.
addCollection({
  prefix: "iconoven",
  width: 24,
  height: 24,
  icons: {
    file: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M13.75 2.75h-6.5a2.5 2.5 0 0 0-2.5 2.5v13.5a2.5 2.5 0 0 0 2.5 2.5h9.5a2.5 2.5 0 0 0 2.5-2.5V8.25Z"/><path d="M13.75 2.75v3.5a2 2 0 0 0 2 2h3.5m-10.5 5h6.5m-6.5 3.5h4"/></g>' },
    download: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M3.75 15.25v2.5a2.5 2.5 0 0 0 2.5 2.5h11.5a2.5 2.5 0 0 0 2.5-2.5v-2.5M12 3.75v11.5M7.75 11L12 15.25L16.25 11"/>' },
    trash: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="m5.75 6.25l.85 12.2a2 2 0 0 0 2 1.8h6.8a2 2 0 0 0 2-1.8l.85-12.2Zm-2 0h16.5M9 6.25v-1.5a1.5 1.5 0 0 1 1.5-1.5h3a1.5 1.5 0 0 1 1.5 1.5v1.5m-4.75 4.5v5m3.5-5v5"/>' },
    home: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M3.75 9.75L12 3.25l8.25 6.5v8.5a2 2 0 0 1-2 2H5.75a2 2 0 0 1-2-2Z"/><path d="M9.75 20.25V15.5a2.25 2.25 0 0 1 4.5 0v4.75"/></g>' },
    inbox: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="m2.75 13.25l2.6-7.4a2.5 2.5 0 0 1 2.36-1.6h8.58a2.5 2.5 0 0 1 2.36 1.6l2.6 7.4v4.5a2.5 2.5 0 0 1-2.5 2.5H5.25a2.5 2.5 0 0 1-2.5-2.5Z"/><path d="M2.75 13.25h4.4l1.1 2.2c.25.5.75.8 1.3.8h4.9c.55 0 1.05-.3 1.3-.8l1.1-2.2h4.4"/></g>' },
    "chart-bar": { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M3.75 3.75v14.5a2 2 0 0 0 2 2h14.5M8 17.25v-5m3.5 5v-9m3.5 9v-12m3.5 12v-3.5"/>' },
    "trending-up": { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M3.75 17.25l5.5-5.5l4 4l7-7.5"/><path d="M15.25 8.25h5v5"/></g>' },
    settings: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="m10.36 4.57l.1-.96q.07-.74.82-.74h1.44q.75 0 .82.74l.1.96q.07.74.76 1.03l.43.18q.69.29 1.27-.19l.74-.61q.58-.48 1.11.05l1.02 1.02q.53.53.05 1.11l-.61.74q-.48.58-.19 1.27l.18.43q.29.69 1.03.76l.96.1q.74.07.74.82v1.44q0 .75-.74.82l-.96.1q-.74.07-1.03.76l-.18.43q-.29.69.19 1.27l.61.74q.48.58-.05 1.11l-1.02 1.02q-.53.53-1.11.05l-.74-.61q-.58-.48-1.27-.19l-.43.18q-.69.29-.76 1.03l-.1.96q-.07.74-.82.74h-1.44q-.75 0-.82-.74l-.1-.96q-.07-.74-.76-1.03l-.43-.18q-.69-.29-1.27.19l-.74.61q-.58.48-1.11-.05l-1.02-1.02q-.53-.53-.05-1.11l.61-.74q.48-.58.19-1.27l-.18-.43q-.29-.69-1.03-.76l-.96-.1q-.74-.07-.74-.82v-1.44q0-.75.74-.82l.96-.1q.74-.07 1.03-.76l.18-.43q.29-.69-.19-1.27l-.61-.74q-.48-.58.05-1.11l1.02-1.02q.53-.53 1.11-.05l.74.61q.58.48 1.27.19l.43-.18q.69-.29.76-1.03"/><circle cx="12" cy="12" r="3"/></g>' },
    sliders: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M4.25 6.75h4.5m5.5 0h5.5M4.25 12h9.5m5.5 0h.5M4.25 17.25h2.5m5.5 0h7.5"/><circle cx="11.5" cy="6.75" r="2.25"/><circle cx="16.5" cy="12" r="2.25"/><circle cx="9.5" cy="17.25" r="2.25"/></g>' },
    list: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="1.5" d="M9.25 6h11m-11 6h11m-11 6h11"/><path stroke-width="2" d="M4.25 6h.01m-.01 6h.01m-.01 6h.01"/></g>' },
    repeat: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M4.25 11.25v-1a4 4 0 0 1 4-4h11.5M16.5 3l3.25 3.25L16.5 9.5m3.25 3.25v1a4 4 0 0 1-4 4H4.25M7.5 21l-3.25-3.25L7.5 14.5"/>' },
    flag: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M5.25 4.5c2-1 4-1.25 6.75 0s4.75 1 7.5 0v9.75c-2.75 1-4.75 1.25-7.5 0s-4.75-1-6.75 0Zm0 16.75V3.75"/>' },
    "fine-tune": { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M10 2.75q.87 6.38 7.25 7.25q-6.38.87-7.25 7.25q-.87-6.38-7.25-7.25Q9.13 9.13 10 2.75m3.5 16.5h2m3.5 0h2.25"/><circle cx="17.25" cy="19.25" r="1.75"/></g>' },
    "database-backup": { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M4.25 6.25c0-1.95 3.45-3.5 7.75-3.5s7.75 1.55 7.75 3.5v11.5c0 1.95-3.45 3.5-7.75 3.5s-7.75-1.55-7.75-3.5Z"/><path d="M4.25 6.25c0 1.95 3.45 3.5 7.75 3.5s7.75-1.55 7.75-3.5M4.25 12c0 1.95 3.45 3.5 7.75 3.5s7.75-1.55 7.75-3.5"/></g>' },
    moon: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M12 3a6.5 6.5 0 0 0 9 9a9 9 0 1 1-9-9"/><path d="M17.5 3.75q.33 2.42 2.75 2.75q-2.42.33-2.75 2.75q-.33-2.42-2.75-2.75q2.42-.33 2.75-2.75"/></g>' },
    sun: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><circle cx="12" cy="12" r="4.25"/><path d="M19 12h2.25m-4.3 4.95l1.59 1.59M12 19v2.25m-4.95-4.3l-1.59 1.59M5 12H2.75m4.3-4.95L5.46 5.46M12 5V2.75m4.95 4.3l1.59-1.59"/></g>' },
    contrast: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M12 2.75a9.25 9.25 0 0 0 0 18.5m0-18.5a9.25 9.25 0 0 1 0 18.5Z"/>' },
    plus: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M12 4.25v15.5M4.25 12h15.5"/>' },
    minus: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M4.25 12h15.5"/>' },
    "arrow-left": { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M19.75 12H4.25M10 6.25L4.25 12L10 17.75"/>' },
    refresh: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M19.48 8.51A8.25 8.25 0 0 0 3.75 12m16.5-7.5v4.25H16M4.52 15.49A8.25 8.25 0 0 0 20.25 12m-16.5 7.5v-4.25H8"/>' },
    "kanban-board": { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect width="18.5" height="17.5" x="2.75" y="3.25" stroke-width="1.5" rx="2"/><path stroke-width="1.5" d="M2.75 7.5h18.5"/><path stroke-width="2" d="M5.33 10.75h2m-2 3.5h2m9.34-3.5h2m-2 3.5h2m-2 3.5h2m-7.67-7h2"/></g>' },
    "folder-open": { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M2.75 12V7.25a2.5 2.5 0 0 1 2.5-2.5h3.6a2 2 0 0 1 1.6.8L11.55 7a2 2 0 0 0 1.6.8h3.6a2.5 2.5 0 0 1 2.5 2.5v.5"/><path d="M7.5 10.75H20q1.25 0 .83 1.18l-2.16 6.14q-.42 1.18-1.67 1.18H4q-1.25 0-.77-1.16l2.54-6.18q.48-1.16 1.73-1.16"/></g>' },
    chat: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="1.5" d="M12 3.25c4.85 0 8.75 3.5 8.75 7.85s-3.9 7.85-8.75 7.85c-1.1 0-2.15-.18-3.1-.5L4.6 20c-.6.2-1.15-.4-.9-.95l1.2-2.9c-1-1.4-1.65-3.15-1.65-5.05c0-4.35 3.9-7.85 8.75-7.85"/><path stroke-width="2" d="M8 11.1h.01m3.99 0h.01m3.99 0h.01"/></g>' },
    "warning-triangle": { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="1.5" d="m12.98 4.99l7.29 13.02q.98 1.74-1.02 1.74H4.75q-2 0-1.02-1.74l7.29-13.02q.98-1.74 1.96 0"/><path stroke-width="1.5" d="M12 9.5v4"/><path stroke-width="2" d="M12 16.5h.01"/></g>' },
    clock: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><circle cx="12" cy="12" r="9.25"/><path d="M12 7.25V12l3 2"/></g>' },
    search: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><circle cx="10.75" cy="10.75" r="6.75"/><path d="m15.75 15.75l4.5 4.5"/></g>' },
    "chevron-down": { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="m6.5 9.25l5.5 5.5l5.5-5.5"/>' },
    "chevron-up": { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="m6.5 14.75l5.5-5.5l5.5 5.5"/>' },
    "chevron-left": { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="m14.75 6.5l-5.5 5.5l5.5 5.5"/>' },
    "chevron-right": { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="m9.25 6.5l5.5 5.5l-5.5 5.5"/>' },
    copy: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><rect width="11.5" height="13.5" x="8.25" y="7.25" rx="2"/><path d="M15.75 7.25v-2a2 2 0 0 0-2-2h-7.5a2 2 0 0 0-2 2v9.5a2 2 0 0 0 2 2h2"/></g>' },
    check: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="m4.75 12.75l4.5 4.5l10-10.5"/>' },
    "more-horizontal": { body: '<g fill="currentColor"><circle cx="6" cy="12" r="1.75"/><circle cx="12" cy="12" r="1.75"/><circle cx="18" cy="12" r="1.75"/></g>' },
    undo: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M8.25 7.25L4 11.5l4.25 4.25M4.5 11.5H14a5 5 0 0 1 0 10h-2.5"/>' },
    columns: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><rect width="17.5" height="15.5" x="3.25" y="4.25" rx="2"/><path d="M9.25 4.25v15.5m5.5-15.5v15.5"/></g>' },
    subtask: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><rect width="5.5" height="5.5" x="3.75" y="3.75" rx="1"/><rect width="5.5" height="5.5" x="14.75" y="14.75" rx="1"/><rect width="5.5" height="5.5" x="14.75" y="4.75" rx="1"/><path d="M6.5 9.25v8.25h8.25M6.5 11.5h4.25v-4h4"/></g>' },
    link: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M10.25 13.75a4.25 4.25 0 0 0 6.01 0l2.49-2.49a4.25 4.25 0 0 0-6.01-6.01l-1.42 1.42m2.43 3.58a4.25 4.25 0 0 0-6.01 0l-2.49 2.49a4.25 4.25 0 0 0 6.01 6.01l1.42-1.42"/>' },
    eye: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M2.75 12s3.5-6.25 9.25-6.25S21.25 12 21.25 12s-3.5 6.25-9.25 6.25S2.75 12 2.75 12Z"/><circle cx="12" cy="12" r="2.75"/></g>' },
    focus: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><circle cx="12" cy="12" r="8.25"/><circle cx="12" cy="12" r="4.25"/><circle cx="12" cy="12" r="1" fill="currentColor"/></g>' },
    "check-square": { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><rect width="16.5" height="16.5" x="3.75" y="3.75" rx="2"/><path d="m8.25 12.25l2.5 2.5l5-5.5"/></g>' },
    robot: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><rect width="15.5" height="11.5" x="4.25" y="7.75" rx="2.5"/><path d="M12 3.75v4m-2.5-4h5M2.25 12.5h2m15.5 0h2m-12.5 3.25h5.5"/><circle cx="9.25" cy="12.25" r=".75" fill="currentColor"/><circle cx="14.75" cy="12.25" r=".75" fill="currentColor"/></g>' },
    play: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M7.25 5.25v13.5l11.25-6.75Z"/>' },
    upload: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M3.75 15.25v2.5a2.5 2.5 0 0 0 2.5 2.5h11.5a2.5 2.5 0 0 0 2.5-2.5v-2.5M12 15.25V3.75M7.75 8L12 3.75L16.25 8"/>' },
    menu: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M4.25 6.75h15.5M4.25 12h15.5M4.25 17.25h15.5"/>' },
    "git-branch": { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><circle cx="6.75" cy="6.25" r="2.25"/><circle cx="6.75" cy="17.75" r="2.25"/><circle cx="17.25" cy="9.25" r="2.25"/><path d="M6.75 8.5v7m10.5-4v.75a4.5 4.5 0 0 1-4.5 4.5H9"/></g>' },
    constellation: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><circle cx="12" cy="12" r="2.5"/><circle cx="5.25" cy="6.5" r="1.75"/><circle cx="18.75" cy="6.5" r="1.75"/><circle cx="6.25" cy="18.25" r="1.75"/><circle cx="18.25" cy="17.75" r="1.75"/><path d="M6.75 7.75L10 10.25m7.25-2.5L14 10.25m-6.25 6.5l2.75-3.25m6.25 3L14 13.75"/></g>' },
    bell: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M18 8.75a6 6 0 1 0-12 0c0 6.5-2.25 8-2.25 8h16.5S18 15.25 18 8.75"/><path d="M13.73 20a2 2 0 0 1-3.46 0"/></g>' },
    calendar: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><rect width="17.5" height="16.5" x="3.25" y="4.25" rx="2"/><path d="M3.25 9.25h17.5M8 2.75v3m8-3v3m-8.5 7.5h2m3 0h2m-7 3.5h2m3 0h2"/></g>' },
    roadmap: { body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><rect width="17.5" height="16.5" x="3.25" y="3.75" rx="2"/><path d="M3.25 8.25h17.5M6.5 11.75h6m-2.5 4h7.5M12 8.25v12"/></g>' },
    maximize: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M15.25 4.25h4.5v4.5m0-4.5l-5.5 5.5m-5.5 10h-4.5v-4.5m0 4.5l5.5-5.5"/>' },
    minimize: { body: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M19.75 9.75h-4.5v-4.5m0 4.5l5.5-5.5m-16.5 10h4.5v4.5m0-4.5l-5.5 5.5"/>' },
  },
});
</script>

<script setup lang="ts">
import { computed, watchEffect } from "vue";
import { Icon } from "@iconify/vue";
import { NIcon } from "naive-ui";

const props = defineProps<{ name: `${string}:${string}`; size?: number }>();
const iconSize = computed<number | string>(() => {
  if (props.size === undefined) return "1em";
  if (props.size >= 40) return 48;
  if (props.size >= 22) return 24;
  if (props.size >= 18) return 20;
  return 16;
});

watchEffect(() => {
  const prefix = props.name.split(":", 1)[0] ?? "";
  if (import.meta.env.DEV && prefix !== "iconoven" && !warnedPrefixes.has(prefix)) {
    warnedPrefixes.add(prefix);
    console.warn(`[KbIcon] Iconify prefix "${prefix}" is not registered in the offline icon bundle.`);
  }
});
</script>

<template>
  <NIcon :size="iconSize" aria-hidden="true">
    <Icon :icon="name" width="1em" height="1em" aria-hidden="true" />
  </NIcon>
</template>
