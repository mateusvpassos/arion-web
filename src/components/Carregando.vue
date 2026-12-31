<template>
  <div class="carregando" role="status"><span aria-hidden="true" class="ms gira">progress_activity</span><slot>Carregando…</slot></div>
</template>

<style scoped>
.carregando { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 32px 0; color: var(--muted); }
.carregando .ms { color: var(--accent); }
</style>
