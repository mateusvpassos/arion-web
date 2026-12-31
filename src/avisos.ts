// Avisos na tela: toda ação que grava, apaga ou gera arquivo mostra que está
// andando, que deu certo ou que falhou. Quem desenha é components/Avisos.vue
// (fica por cima de qualquer tela, então sobrevive ao "voltar").
import { reactive } from 'vue';

export type TipoAviso = 'andando' | 'ok' | 'espera' | 'erro';
export interface Aviso { id: number; tipo: TipoAviso; texto: string; desfazer?: () => void }
/** O que mostrar enquanto grava e depois. calado = só avisa se falhar, dizendo
 *  o que era; null = calado, sem dizer. desfazer = botão no aviso. */
export type Msg = { fazendo: string; feito: string; desfazer?: () => void } | { calado: string } | null;
export type Resultado = 'ok' | 'guardado' | 'falhou';

export const avisos = reactive<Aviso[]>([]);
export const rede = reactive({ fora: !navigator.onLine });
window.addEventListener('online', () => { rede.fora = false; });
window.addEventListener('offline', () => { rede.fora = true; });

let seq = 0;
const relogios = new Map<number, number>();

export function fechar(id: number) {
  clearTimeout(relogios.get(id));
  relogios.delete(id);
  const i = avisos.findIndex((a) => a.id === id);
  if (i >= 0) avisos.splice(i, 1);
}

/** Trocou de grupo: desfazer mexeria no grupo errado. */
export function semDesfazer() { for (const a of avisos) a.desfazer = undefined; }

function mostrar(tipo: TipoAviso, texto: string, id = ++seq): number {
  clearTimeout(relogios.get(id));
  const a = avisos.find((x) => x.id === id);
  if (a) { a.tipo = tipo; a.texto = texto; } else avisos.push({ id, tipo, texto });
  // muitos de uma vez cobririam a tela: saem os prontos mais velhos
  while (avisos.length > 3) {
    const velho = avisos.find((x) => x.tipo === 'ok' && x.id !== id);
    if (!velho) break;
    fechar(velho.id);
  }
  // erro fica até a pessoa fechar; o que está andando, até acabar
  if (tipo === 'ok') relogios.set(id, window.setTimeout(() => fechar(id), a?.desfazer ? 8000 : 3500));
  if (tipo === 'espera') relogios.set(id, window.setTimeout(() => fechar(id), 12000));
  return id;
}

export const avisar = (texto: string) => { mostrar('ok', texto); };
export const avisarErro = (texto: string) => {
  // o mesmo erro repetido não empilha
  if (!avisos.some((a) => a.tipo === 'erro' && a.texto === texto)) mostrar('erro', texto);
};

export function textoErro(e: unknown): string {
  const x = e as { code?: string; message?: string };
  if (x?.code === 'permission-denied') return 'Sem permissão para essa mudança. Ela foi desfeita.';
  if (x?.code === 'unavailable') return 'Sem conexão com a nuvem. Confira a internet e tente de novo.';
  if (x?.code === 'resource-exhausted') return 'A nuvem do Arion chegou ao limite de uso de hoje. Tente mais tarde.';
  return `Não deu certo: ${x?.message ?? e}`;
}

// sem internet o Firestore não responde nem dá erro: guarda aqui e manda quando
// voltar. Depois deste tempo o aviso deixa de girar e explica isso.
const DEMORA = 6000;

// várias gravações de uma ação só (importar, excluir...) = um aviso só
let lote: Promise<unknown>[] | null = null;

/** Mostra o andamento de uma gravação. Nunca rejeita. */
export function acompanhar(p: Promise<unknown>, m: Msg): Promise<Resultado> {
  if (lote) { lote.push(p); return p.then(() => 'ok' as const, () => 'falhou' as const); }
  const msg = m && 'fazendo' in m ? m : null;
  const oque = msg ? msg.fazendo.replace(/…$/, '') : m && 'calado' in m ? m.calado : '';
  const id = msg ? mostrar('andando', msg.fazendo) : ++seq;
  let desfeito = false;
  if (msg?.desfazer) {
    const f = msg.desfazer;
    avisos.find((a) => a.id === id)!.desfazer = () => { desfeito = true; fechar(id); f(); };
  }
  return new Promise((pronto) => {
    const demora = setTimeout(() => {
      if (msg && !desfeito) {
        mostrar('espera', 'A nuvem ainda não respondeu. A mudança está guardada neste navegador e vai sozinha '
          + 'quando a conexão voltar.', id);
      }
      pronto('guardado');
    }, rede.fora ? 600 : DEMORA);
    p.then(() => {
      clearTimeout(demora);
      if (msg && !desfeito) mostrar('ok', msg.feito, id);
      pronto('ok');
    }, (e) => {
      clearTimeout(demora);
      console.error(e);
      fechar(id);
      avisarErro((oque ? `${oque}: ` : '') + textoErro(e));
      pronto('falhou');
    });
  });
}

/** Junta tudo que [f] gravar num aviso só. */
export function emLote(msg: Msg, f: () => void): Promise<Resultado> {
  if (lote) { f(); return Promise.resolve('ok'); }
  const l: Promise<unknown>[] = [];
  lote = l;
  try { f(); } finally { lote = null; }
  if (!l.length) return Promise.resolve('ok');
  return acompanhar(Promise.all(l), msg);
}

/** Trabalho feito aqui mesmo (gerar arquivo): sem internet também termina. */
export async function executar(msg: { fazendo: string; feito: string }, f: () => unknown): Promise<boolean> {
  const id = mostrar('andando', msg.fazendo);
  // deixa a tela desenhar o aviso antes de um trabalho que trava a página
  await new Promise((r) => setTimeout(r, 30));
  try {
    await f();
    mostrar('ok', msg.feito, id);
    return true;
  } catch (e) {
    console.error(e);
    fechar(id);
    avisarErro(textoErro(e));
    return false;
  }
}
