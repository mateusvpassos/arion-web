<script setup lang="ts">
// Botão que espera a ação acabar: gira, não aceita segundo clique.
import { ref } from 'vue';
const props = defineProps<{ acao: () => unknown; icone?: string; disabled?: boolean }>();
const andando = ref(false);
async function clicar() {
  if (andando.value) return;
  andando.value = true;
  try { await props.acao(); } finally { andando.value = false; }
}
</script>

<template>
  <button type="button" class="btn" :disabled="disabled || andando" :aria-busy="andando" @click="clicar">
    <span v-if="andando" aria-hidden="true" class="ms gira">progress_activity</span>
    <span v-else-if="icone" aria-hidden="true" class="ms">{{ icone }}</span><slot />
  </button>
</template>
