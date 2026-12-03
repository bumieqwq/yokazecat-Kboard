<script setup lang="ts">
import { Icon, addCollection } from "@iconify/vue";

addCollection({
  prefix: "ic",
  width: 24,
  height: 24,
  icons: {
    "round-home": { body: '<path fill="currentColor" d="m12 3 9 8h-3v9h-5v-6h-2v6H6v-9H3z"/>' },
    "round-inbox": { body: '<path fill="currentColor" d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2m0 12h-4a3 3 0 0 1-6 0H5V5h14z"/>' },
    "round-assessment": { body: '<path fill="currentColor" d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2m2 12v4h2v-4zm4-5v9h2v-9zm4-4v13h2V6z"/>' },
    "round-settings": { body: '<path fill="currentColor" d="m19.4 13 .1-1-.1-1 2-1.5-2-3.5-2.4 1a7 7 0 0 0-1.7-1L15 3h-4l-.4 2.9a7 7 0 0 0-1.7 1l-2.4-1-2 3.5 2 1.5-.1 1 .1 1-2 1.5 2 3.5 2.4-1a7 7 0 0 0 1.7 1L11 22h4l.4-2.9a7 7 0 0 0 1.7-1l2.4 1 2-3.5zM13 15a3 3 0 1 1 0-6 3 3 0 0 1 0 6"/>' },
    "round-view-list": { body: '<path fill="currentColor" d="M4 5h2v2H4zm4 0h12v2H8zM4 11h2v2H4zm4 0h12v2H8zM4 17h2v2H4zm4 0h12v2H8z"/>' },
    "round-repeat": { body: '<path fill="currentColor" d="M7 7h11l-2-2 1.4-1.4L22 8l-4.6 4.4L16 11l2-2H7a2 2 0 0 0-2 2v2H3v-2a4 4 0 0 1 4-4m10 10H6l2 2-1.4 1.4L2 16l4.6-4.4L8 13l-2 2h11a2 2 0 0 0 2-2v-2h2v2a4 4 0 0 1-4 4"/>' },
    "round-flag": { body: '<path fill="currentColor" d="M5 3h2v2h12l-2 5 2 5H7v6H5z"/>' },
    "round-bar-chart": { body: '<path fill="currentColor" d="M4 19h16v2H2V3h2zm3-2V9h3v8zm5 0V5h3v12zm5 0v-6h3v6z"/>' },
    "round-tune": { body: '<path fill="currentColor" d="M3 6h8v2H3zm12 0h6v2h-6zM11 4h4v6h-4zM3 16h3v2H3zm7 0h11v2H10zm-4-2h4v6H6z"/>' },
    "round-backup": { body: '<path fill="currentColor" d="M12 3a9 9 0 0 0-9 9H1l3 3 3-3H5a7 7 0 1 1 2.1 5l-1.4 1.4A9 9 0 1 0 12 3m-1 4v5l4 2 .9-1.8-2.9-1.5V7z"/>' },
    "round-dark-mode": { body: '<path fill="currentColor" d="M12 3a9 9 0 1 0 9 9 8 8 0 0 1-9-9"/>' },
    "round-light-mode": { body: '<path fill="currentColor" d="M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10m-1-5h2v3h-2zm0 17h2v3h-2zM2 11h3v2H2zm17 0h3v2h-3zM4.2 5.6l1.4-1.4 2.1 2.1-1.4 1.4zm12.1 12.1 1.4-1.4 2.1 2.1-1.4 1.4zM4.2 18.4l2.1-2.1 1.4 1.4-2.1 2.1zm12.1-12.1 2.1-2.1 1.4 1.4-2.1 2.1z"/>' },
    "round-brightness-auto": { body: '<path fill="currentColor" d="M12 3a9 9 0 1 0 0 18V3m-1 11 1-3 1 3zm2 2-.6-1.5h-2.8L9 16H7l3.3-8h1.5l3.3 8z"/>' },
    "round-add": { body: '<path fill="currentColor" d="M18 13h-5v5c0 .55-.45 1-1 1s-1-.45-1-1v-5H6c-.55 0-1-.45-1-1s.45-1 1-1h5V6c0-.55.45-1 1-1s1 .45 1 1v5h5c.55 0 1-.45 1-1s-.45-1-1-1"/>' },
    "round-arrow-back": { body: '<path fill="currentColor" d="M19 11H7.83l4.88-4.88c.39-.39.39-1.03 0-1.42a.996.996 0 0 0-1.41 0l-6.59 6.59a.996.996 0 0 0 0 1.41l6.59 6.59a.996.996 0 1 0 1.41-1.41L7.83 13H19c.55 0 1-.45 1-1s-.45-1-1-1"/>' },
    "round-refresh": { body: '<path fill="currentColor" d="M17.65 6.35a7.95 7.95 0 0 0-6.48-2.31c-3.67.37-6.69 3.35-7.1 7.02C3.52 15.91 7.27 20 12 20a7.98 7.98 0 0 0 7.21-4.56c.32-.67-.16-1.44-.9-1.44c-.37 0-.72.2-.88.53a5.994 5.994 0 0 1-6.8 3.31c-2.22-.49-4.01-2.3-4.48-4.52A6.002 6.002 0 0 1 12 6c1.66 0 3.14.69 4.22 1.78l-1.51 1.51c-.63.63-.19 1.71.7 1.71H19c.55 0 1-.45 1-1V6.41c0-.89-1.08-1.34-1.71-.71z"/>' },
    "round-view-kanban": { body: '<path fill="currentColor" d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2M8 17c-.55 0-1-.45-1-1V8c0-.55.45-1 1-1s1 .45 1 1v8c0 .55-.45 1-1 1m4-5c-.55 0-1-.45-1-1V8c0-.55.45-1 1-1s1 .45 1 1v3c0 .55-.45 1-1 1m4 3c-.55 0-1-.45-1-1V8c0-.55.45-1 1-1s1 .45 1 1v6c0 .55-.45 1-1 1"/>' },
    "round-folder-open": { body: '<path fill="currentColor" d="M20 6h-8l-1.41-1.41C10.21 4.21 9.7 4 9.17 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2m-1 12H5c-.55 0-1-.45-1-1V9c0-.55.45-1 1-1h14c.55 0 1 .45 1 1v8c0 .55-.45 1-1 1"/>' },
    "round-chat-bubble-outline": { body: '<path fill="currentColor" d="M20 4v12H5.17L4 17.17V4zm0-2H4c-1.1 0-2 .9-2 2v15.59c0 .89 1.08 1.34 1.71.71L6 18h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2"/>' },
    "round-warning": { body: '<path fill="currentColor" d="M4.47 21h15.06c1.54 0 2.5-1.67 1.73-3L13.73 4.99c-.77-1.33-2.69-1.33-3.46 0L2.74 18c-.77 1.33.19 3 1.73 3M12 14c-.55 0-1-.45-1-1v-2c0-.55.45-1 1-1s1 .45 1 1v2c0 .55-.45 1-1 1m1 4h-2v-2h2z"/>' },
    "round-schedule": { body: '<path fill="currentColor" d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2M12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8s8 3.58 8 8s-3.58 8-8 8m-.22-13h-.06c-.4 0-.72.32-.72.72v4.72c0 .35.18.68.49.86l4.15 2.49c.34.2.78.1.98-.24a.71.71 0 0 0-.25-.99l-3.87-2.3V7.72c0-.4-.32-.72-.72-.72"/>' },
    "outline-inbox": { body: '<path fill="currentColor" d="M19 3H5c-1.1 0-2 .9-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2m0 16H5v-3h3.56c.69 1.19 1.97 2 3.45 2s2.75-.81 3.45-2H19zm0-5h-4.99c0 1.1-.9 2-2 2s-2-.9-2-2H5V5h14z"/>' },
  },
});
defineProps<{ name: `ic:${string}`; size?: 16 | 20 | 24 }>();
</script>

<template><Icon :icon="name" :width="size ?? 20" :height="size ?? 20" aria-hidden="true" /></template>
