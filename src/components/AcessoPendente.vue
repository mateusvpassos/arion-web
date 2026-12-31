<script setup lang="ts">
// Quem entrou mas ainda não foi liberado: pede acesso com um toque (o dono do
// app libera) ou espera alguém convidar p/ um grupo. Liberado, abre sozinho.
import Botao from './Botao.vue';
import { avisar } from '../avisos';
import { cloud, conferirLiberacao, pedirAcesso, sair } from '../cloud';

async function conferir() {
  await conferirLiberacao();
  // liberado: esta tela some sozinha
  if (cloud.liberado === false) avisar('Ainda não foi liberado');
}
</script>

<template>
  <p v-if="cloud.pedi" class="ok">
    Pedido enviado! Assim que for liberado, esta tela abre sozinha (pode fechar e voltar depois).
  </p>
  <p v-else>
    Toque em “Pedir acesso” e o dono do app libera você. Ou peça p/ alguém que já usa o Arion te adicionar num
    grupo (pelo e-mail {{ cloud.user?.email }}).
  </p>
  <div class="acoes">
    <Botao v-if="cloud.pedi === false" icone="how_to_reg" :acao="pedirAcesso">Pedir acesso</Botao>
    <Botao icone="refresh" :class="{ tonal: cloud.pedi === false }" :acao="conferir">Já fui liberado</Botao>
    <!-- entrou com a conta errada: sem isto não havia como trocar -->
    <button class="btn text" @click="sair()"><span aria-hidden="true" class="ms">logout</span>Trocar de conta</button>
  </div>
</template>

<style scoped>
.acoes { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
</style>
